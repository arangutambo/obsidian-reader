/**
 * Reading Room's public API, v1.
 *
 * Companion plugins copy this file (it has no runtime dependency on Reading Room) and reach the
 * API with `getReadingRoomApi(app)` below. Everything a companion can do goes through these
 * members; nothing else in Reading Room is a contract.
 *
 * Versioning (semver on `apiVersion`):
 * - patch: fixes, no shape change;
 * - minor: members or events added; nothing removed or changed;
 * - major: anything removed, renamed, or changed in meaning.
 * A companion built for 1.x works with any 1.y where y ≥ x.
 */

import type { App, EventRef } from "obsidian";

export const READING_ROOM_PLUGIN_ID = "democratised-read-it-later";
export const API_VERSION = "1.0.0";

/** The members of v1, frozen by a test so a change can't ship without a version bump. */
export const API_MEMBERS = [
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
] as const;

export type DocumentKind = "pdf" | "epub" | "video" | "html";
export type ReadingState = "unread" | "reading" | "finished";

export interface DocumentSummary {
	/** Vault path of the `.reader` file. */
	path: string;
	title: string;
	/** Vault path of the companion note. */
	notePath: string;
	/** Where the source lives: vault-relative, or absolute when outside the vault. */
	sourcePath: string;
	kind: DocumentKind;
	state: ReadingState;
	clips: number;
	/** 0–1 when known. */
	progress?: number;
}

export interface DocumentInfo {
	path: string;
	notePath: string;
	source: { path: string; kind: DocumentKind };
	clipIds: string[];
}

export interface ClipInfo {
	/** The id the note carries as `^hl-<id>` (lowercase). */
	id: string;
	kind: "quote" | "image";
	/** The quoted text, for `kind: "quote"`. */
	text?: string;
	/** Vault path of the image, for `kind: "image"`. */
	assetPath?: string;
	documentPath: string;
	notePath: string;
	sourcePath: string;
	/** Page (or slide) the clip came from, when the source has pages. */
	page?: number;
	/** Seconds into a video, for video clips. */
	time?: number;
	/** `obsidian://reading-room?…` link that opens the document at this clip. */
	deepLink: string;
}

export type RegionWriteStatus = "created" | "updated" | "unchanged" | "conflict";

export interface RegionWriteResult {
	status: RegionWriteStatus;
	/** On a conflict: the sibling note holding what the user had written. */
	conflictPath?: string;
}

/** An action offered on a clip, e.g. "Make a card". Shown by the command "Clip actions…". */
export interface ClipAction {
	/** Unique, prefixed with the companion's id: `anki-desk:make-card`. */
	id: string;
	label: string;
	run(clip: ClipInfo): void | Promise<void>;
}

export interface ReadingRoomEvents {
	"clip-added": { clip: ClipInfo };
	"document-opened": { documentPath: string; notePath: string };
}

export interface ReadingRoomApi {
	readonly apiVersion: string;
	/** Every document on the shelf. Reads each `.reader` file, so don't call it in a loop. */
	listDocuments(): Promise<DocumentSummary[]>;
	getDocument(path: string): Promise<DocumentInfo | null>;
	getClip(documentPath: string, clipId: string): Promise<ClipInfo | null>;
	/** The clip `^hl-<clipId>` in a companion note, resolved to its document. */
	findClipInNote(notePath: string, clipId: string): Promise<ClipInfo | null>;
	deepLink(documentPath: string, clipId?: string): string;
	/** A managed region in a companion's own namespace (`%% <namespace>:begin <name> %%`). */
	readRegion(notePath: string, namespace: string, name: string): Promise<string | null>;
	/**
	 * Replace or append a region in the companion's own namespace. Never writes outside the
	 * markers; a hand-edited region is left alone and its content saved to a `.conflict.md`
	 * sibling. The `reader` namespace is Reading Room's own and is refused.
	 */
	writeRegion(notePath: string, namespace: string, name: string, content: string): Promise<RegionWriteResult>;
	/** Returns a function that removes the action; call it from the companion's `onunload`. */
	registerClipAction(action: ClipAction): () => void;
	/** Pass the result to `this.registerEvent()` so it is removed when the companion unloads. */
	on<K extends keyof ReadingRoomEvents>(event: K, callback: (payload: ReadingRoomEvents[K]) => void): EventRef;
	offref(ref: EventRef): void;
}

/**
 * How a companion finds the API. Returns null when Reading Room is missing, disabled, still
 * loading, or on an incompatible major version, so callers degrade instead of throwing.
 * (Uses Obsidian's undocumented `app.plugins`; this helper is the only place that does.)
 */
export function getReadingRoomApi(app: App): ReadingRoomApi | null {
	const plugins = (app as unknown as { plugins?: { getPlugin?(id: string): unknown } }).plugins;
	const plugin = plugins?.getPlugin?.(READING_ROOM_PLUGIN_ID) as { api?: ReadingRoomApi } | null | undefined;
	const api = plugin?.api;
	if (!api || typeof api.apiVersion !== "string") return null;
	return api.apiVersion.split(".")[0] === API_VERSION.split(".")[0] ? api : null;
}
