import { describe, expect, it } from "vitest";

import { TFile } from "obsidian";
import { ReadingRoomApiImpl } from "../../src/api/api";
import { API_MEMBERS, API_VERSION, getReadingRoomApi } from "../../src/api/types";

/** A vault with just enough behaviour for the API: files by path, read, process, create. */
function fakeApp(files: Record<string, string>) {
	const tfile = (path: string) => Object.assign(new TFile(), { path });
	const vault = {
		getName: () => "My Vault",
		getAbstractFileByPath: (p: string) => (p in files ? tfile(p) : null),
		cachedRead: async (f: { path: string }) => files[f.path],
		read: async (f: { path: string }) => files[f.path],
		process: async (f: { path: string }, fn: (d: string) => string) => (files[f.path] = fn(files[f.path])),
		modify: async (f: { path: string }, d: string) => void (files[f.path] = d),
		create: async (p: string, d: string) => void (files[p] = d),
	};
	return { vault, files } as const;
}

describe("public API v1 contract", () => {
	it("is frozen: changing the member list needs a deliberate version bump", () => {
		expect(API_VERSION).toBe("1.0.0");
		expect([...API_MEMBERS]).toEqual([
			"apiVersion",
			"listDocuments",
			"getDocument",
			"getClip",
			"findClipInNote",
			"deepLink",
			"readRegion",
			"writeRegion",
			"registerClipAction",
			"on",
			"offref",
		]);
	});

	it("the implementation provides every member", () => {
		const api = new ReadingRoomApiImpl(fakeApp({}) as never);
		for (const m of API_MEMBERS) expect(api[m], m).toBeDefined();
		expect(api.apiVersion).toBe(API_VERSION);
	});

	it("getReadingRoomApi degrades to null when missing or on another major version", () => {
		const withPlugin = (api: unknown) => ({ plugins: { getPlugin: (id: string) => (id === "democratised-read-it-later" ? { api } : null) } });
		expect(getReadingRoomApi({} as never)).toBeNull();
		expect(getReadingRoomApi(withPlugin(undefined) as never)).toBeNull();
		expect(getReadingRoomApi(withPlugin({ apiVersion: "2.0.0" }) as never)).toBeNull();
		const v1 = { apiVersion: "1.3.0" };
		expect(getReadingRoomApi(withPlugin(v1) as never)).toBe(v1);
	});
});

describe("companion regions through the API", () => {
	it("writes its own namespace, refuses Reading Room's, and saves a conflict sibling on a hand-edit", async () => {
		const { vault, files } = fakeApp({ "Sources/Paper.md": "# Paper\n\nMy notes.\n" });
		const api = new ReadingRoomApiImpl({ vault } as never);
		await expect(api.writeRegion("Sources/Paper.md", "reader", "x", "y")).rejects.toThrow(/not a namespace/);
		expect((await api.writeRegion("Sources/Paper.md", "anki", "cards", "card text")).status).toBe("created");
		expect(await api.readRegion("Sources/Paper.md", "anki", "cards")).toBe("card text");
		expect(files["Sources/Paper.md"]).toContain("My notes.");
		files["Sources/Paper.md"] = files["Sources/Paper.md"].replace("card text", "my edit");
		const r = await api.writeRegion("Sources/Paper.md", "anki", "cards", "new cards");
		expect(r).toEqual({ status: "conflict", conflictPath: "Sources/Paper.anki-cards.conflict.md" });
		expect(files["Sources/Paper.anki-cards.conflict.md"]).toBe("my edit");
		expect(files["Sources/Paper.md"]).toContain("my edit");
	});
});

describe("clips and events", () => {
	const reader = JSON.stringify({
		version: 2,
		source: { path: "Sources/Paper.pdf", kind: "pdf" },
		notePath: "Sources/Paper.md",
		clips: { "01ABC": { surface: { kind: "pdf-page", index: 12 } } },
		view: { surface: 1, zoom: 1, scroll: 0 },
	});
	const note = "# Paper\n\n- > Spaced practice beats massed practice. ^hl-01abc\n\t\n";

	it("resolves a clip from its note to its document, with text, page and a deep link", async () => {
		const { vault } = fakeApp({ "Sources/Paper.reader": reader, "Sources/Paper.md": note });
		const api = new ReadingRoomApiImpl({ vault } as never);
		const clip = await api.findClipInNote("Sources/Paper.md", "01ABC");
		expect(clip).toMatchObject({
			id: "01abc",
			kind: "quote",
			text: "Spaced practice beats massed practice.",
			documentPath: "Sources/Paper.reader",
			sourcePath: "Sources/Paper.pdf",
			page: 12,
		});
		expect(clip!.deepLink).toBe("obsidian://reading-room?vault=My%20Vault&doc=Sources%2FPaper.reader&clip=01abc");
	});

	it("delivers events to listeners until they unregister, and a failing listener can't break the reader", () => {
		const api = new ReadingRoomApiImpl(fakeApp({}) as never);
		const seen: string[] = [];
		const ref = api.on("document-opened", (p) => seen.push(p.documentPath));
		api.on("document-opened", () => {
			throw new Error("listener bug");
		});
		api.emit("document-opened", { documentPath: "a.reader", notePath: "a.md" });
		api.offref(ref);
		api.emit("document-opened", { documentPath: "b.reader", notePath: "b.md" });
		expect(seen).toEqual(["a.reader"]);
	});

	it("clip actions register and unregister", () => {
		const api = new ReadingRoomApiImpl(fakeApp({}) as never);
		const off = api.registerClipAction({ id: "anki-desk:make-card", label: "Make a card", run: () => {} });
		expect(api.clipActions().map((a) => a.id)).toEqual(["anki-desk:make-card"]);
		off();
		expect(api.clipActions()).toEqual([]);
	});
});
