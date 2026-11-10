/**
 * The implementation behind `plugin.api` (see `types.ts` for the contract and versioning).
 *
 * Thin by design: every member reuses what Reading Room already does internally (the shelf
 * scan, the `.reader` parser, the note's clip parser, managed regions), so the API can't drift
 * from the plugin's own behaviour.
 */

import { Events, TFile, type App, type EventRef } from "obsidian";

import { findRegion, isValidNamespace, writeRegion as writeRegionText } from "../core/managed-region";
import { scanLibrary } from "../library/scan";
import { parseClips } from "../note/parse";
import { parseDocument, type ReaderDocument } from "../reader/document";
import {
	API_VERSION,
	type ClipAction,
	type ClipInfo,
	type DocumentInfo,
	type DocumentSummary,
	type ReadingRoomApi,
	type ReadingRoomEvents,
	type RegionWriteResult,
} from "./types";

export const DEEP_LINK_ACTION = "reading-room";

export class ReadingRoomApiImpl implements ReadingRoomApi {
	readonly apiVersion = API_VERSION;
	private readonly events = new Events();
	private readonly actions = new Map<string, ClipAction>();

	constructor(private readonly app: App) {}

	async listDocuments(): Promise<DocumentSummary[]> {
		const entries = await scanLibrary(this.app);
		return entries.map((e) => ({
			path: e.path,
			title: e.title,
			notePath: e.notePath,
			sourcePath: e.sourcePath,
			kind: e.kind,
			state: e.state,
			clips: e.clips,
			progress: e.progress,
		}));
	}

	async getDocument(path: string): Promise<DocumentInfo | null> {
		const doc = await this.readDocument(path);
		if (!doc) return null;
		return { path, notePath: doc.notePath, source: { path: doc.source.path, kind: doc.source.kind }, clipIds: Object.keys(doc.clips).map((id) => id.toLowerCase()) };
	}

	async getClip(documentPath: string, clipId: string): Promise<ClipInfo | null> {
		const doc = await this.readDocument(documentPath);
		if (!doc) return null;
		return this.clipFrom(documentPath, doc, clipId);
	}

	async findClipInNote(notePath: string, clipId: string): Promise<ClipInfo | null> {
		// The two-file contract names the sidecar after the note, so try that first; the shelf
		// scan is the fallback for a note that was renamed by hand.
		const guess = notePath.replace(/\.md$/, ".reader");
		const direct = await this.readDocument(guess);
		if (direct && direct.notePath === notePath) return this.clipFrom(guess, direct, clipId);
		const entry = (await scanLibrary(this.app)).find((e) => e.notePath === notePath);
		return entry ? this.getClip(entry.path, clipId) : null;
	}

	deepLink(documentPath: string, clipId?: string): string {
		const vault = encodeURIComponent(this.app.vault.getName());
		const clip = clipId ? `&clip=${encodeURIComponent(clipId.toLowerCase())}` : "";
		return `obsidian://${DEEP_LINK_ACTION}?vault=${vault}&doc=${encodeURIComponent(documentPath)}${clip}`;
	}

	async readRegion(notePath: string, namespace: string, name: string): Promise<string | null> {
		const file = this.app.vault.getAbstractFileByPath(notePath);
		if (!(file instanceof TFile)) return null;
		return findRegion(await this.app.vault.cachedRead(file), name, namespace)?.content ?? null;
	}

	async writeRegion(notePath: string, namespace: string, name: string, content: string): Promise<RegionWriteResult> {
		if (!isValidNamespace(namespace) || namespace === "reader") {
			throw new Error(`Reading Room API: "${namespace}" is not a namespace a companion can write.`);
		}
		const file = this.app.vault.getAbstractFileByPath(notePath);
		if (!(file instanceof TFile)) throw new Error(`Reading Room API: no note at ${notePath}.`);
		const out: { status: RegionWriteResult["status"]; conflict?: string } = { status: "unchanged" };
		await this.app.vault.process(file, (data) => {
			const r = writeRegionText(data, name, content, namespace);
			out.status = r.status;
			out.conflict = r.conflictingContent;
			return r.text;
		});
		const { status, conflict } = out;
		if (status !== "conflict") return { status };
		const conflictPath = notePath.replace(/\.md$/, `.${namespace}-${name}.conflict.md`);
		const existing = this.app.vault.getAbstractFileByPath(conflictPath);
		const body = conflict ?? "";
		if (existing instanceof TFile) await this.app.vault.modify(existing, body);
		else await this.app.vault.create(conflictPath, body);
		return { status, conflictPath };
	}

	registerClipAction(action: ClipAction): () => void {
		this.actions.set(action.id, action);
		return () => {
			if (this.actions.get(action.id) === action) this.actions.delete(action.id);
		};
	}

	on<K extends keyof ReadingRoomEvents>(event: K, callback: (payload: ReadingRoomEvents[K]) => void): EventRef {
		return this.events.on(event, callback as (...data: unknown[]) => unknown);
	}

	offref(ref: EventRef): void {
		this.events.offref(ref);
	}

	// ----- used by Reading Room itself, not part of the contract -----

	/** Fired by the reader view. Listener errors never break the reader. */
	emit<K extends keyof ReadingRoomEvents>(event: K, payload: ReadingRoomEvents[K]): void {
		try {
			this.events.trigger(event, payload);
		} catch (error) {
			console.error("Reading Room API: a listener failed", error);
		}
	}

	clipActions(): ClipAction[] {
		return [...this.actions.values()];
	}

	async clipInfo(documentPath: string, doc: ReaderDocument, clipId: string): Promise<ClipInfo | null> {
		return this.clipFrom(documentPath, doc, clipId);
	}

	private async readDocument(path: string): Promise<ReaderDocument | null> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return null;
		try {
			return parseDocument(await this.app.vault.cachedRead(file)).document;
		} catch {
			return null;
		}
	}

	private async clipFrom(documentPath: string, doc: ReaderDocument, clipId: string): Promise<ClipInfo | null> {
		const id = clipId.toLowerCase();
		const key = Object.keys(doc.clips).find((k) => k.toLowerCase() === id);
		if (!key) return null;
		const locator = doc.clips[key];
		const note = this.app.vault.getAbstractFileByPath(doc.notePath);
		const parsed = note instanceof TFile ? parseClips(await this.app.vault.cachedRead(note)).find((c) => c.id === id) : undefined;
		return {
			id,
			kind: parsed?.kind ?? (locator.rect ? "image" : "quote"),
			text: parsed?.kind === "quote" ? parsed.label : undefined,
			assetPath: parsed?.assetPath,
			documentPath,
			notePath: doc.notePath,
			sourcePath: doc.source.path,
			page: locator.time === undefined ? locator.surface.index : undefined,
			time: locator.time,
			deepLink: this.deepLink(documentPath, id),
		};
	}
}
