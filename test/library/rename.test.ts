import { describe, expect, it } from "vitest";

import { isNoop, movesIn, planRename } from "../../src/library/rename";

const BASE = {
	readerPath: "Sources/_decks/Old Name (01k9).reader",
	notePath: "Sources/Old Name (01k9).md",
	sourcePath: "Sources/_decks/Old Name (01k9).html",
};

describe("planRename", () => {
	it("renames all three files a row stands for", () => {
		const plan = planRename({ ...BASE, newTitle: "New Name" });

		expect(plan.reader.to).toBe("Sources/_decks/New Name.reader");
		expect(plan.note?.to).toBe("Sources/New Name.md");
		expect(plan.source?.to).toBe("Sources/_decks/New Name.html");
	});

	it("keeps each file in its own folder", () => {
		/*
		 * The deck and the note live apart — decks in `_decks`, notes in `Sources` — and a
		 * rename must not quietly relocate either into the other's home.
		 */
		const plan = planRename({ ...BASE, newTitle: "New Name" });

		expect(plan.note?.to.startsWith("Sources/")).toBe(true);
		expect(plan.note?.to.startsWith("Sources/_decks/")).toBe(false);
		expect(plan.source?.to.startsWith("Sources/_decks/")).toBe(true);
	});

	it("keeps each file's own extension", () => {
		const pdf = planRename({
			readerPath: "Sources/W2.reader",
			notePath: "Sources/W2.md",
			sourcePath: "Sources/W2.pdf",
			newTitle: "Week 2",
		});

		expect(pdf.source?.to).toBe("Sources/Week 2.pdf");
		expect(pdf.note?.to).toBe("Sources/Week 2.md");
		expect(pdf.reader.to).toBe("Sources/Week 2.reader");
	});

	it("leaves an original that lives outside the vault alone", () => {
		/*
		 * `libraryPath` documents are a real library shared with Zotero, Calibre and Finder.
		 * Renaming a file there because a row was retitled is far beyond what was asked.
		 */
		const plan = planRename({
			...BASE,
			sourcePath: "/Users/someone/Library/Books/whatever.epub",
			newTitle: "New Name",
		});

		expect(plan.source).toBeUndefined();
		expect(plan.skipped).toContain("the original, which lives outside the vault");
	});

	it("copes with a pair that has no note or no source yet", () => {
		const plan = planRename({
			readerPath: "Sources/A.reader",
			notePath: "",
			sourcePath: "",
			newTitle: "B",
		});

		expect(plan.note).toBeUndefined();
		expect(plan.source).toBeUndefined();
		expect(plan.reader.to).toBe("Sources/B.reader");
	});

	it("cleans a title that would not survive as a file name", () => {
		const plan = planRename({ ...BASE, newTitle: 'a/b: "c" | d?' });

		expect(plan.title).not.toMatch(/[\\/:*?"<>|]/);
		expect(plan.reader.to.endsWith(".reader")).toBe(true);
	});

	it("falls back rather than producing a nameless file", () => {
		expect(planRename({ ...BASE, newTitle: "///" }).title).toBe("Document");
		expect(planRename({ ...BASE, newTitle: "   " }).title).toBe("Document");
	});

	it("handles a document at the vault root", () => {
		const plan = planRename({
			readerPath: "A.reader",
			notePath: "A.md",
			sourcePath: "A.pdf",
			newTitle: "B",
		});

		expect(plan.reader.to).toBe("B.reader");
		expect(plan.note?.to).toBe("B.md");
		expect(plan.source?.to).toBe("B.pdf");
	});
});

describe("movesIn", () => {
	it("moves the source first and the sidecar last", () => {
		// The sidecar names the other two, so it is rewritten and moved once they have landed.
		const plan = planRename({ ...BASE, newTitle: "New Name" });

		expect(movesIn(plan).map((m) => m.from)).toEqual([
			"Sources/_decks/Old Name (01k9).html",
			"Sources/Old Name (01k9).md",
			"Sources/_decks/Old Name (01k9).reader",
		]);
	});

	it("does nothing at all when the name has not changed", () => {
		const plan = planRename({ ...BASE, newTitle: "Old Name (01k9)" });

		expect(movesIn(plan)).toEqual([]);
		expect(isNoop(plan)).toBe(true);
	});
});
