/**
 * What the library pane shows, and in what order.
 *
 * A row per document, built from its `.reader` file and its note. Everything here is derived —
 * nothing new is stored — because a library that keeps its own index goes stale the moment you
 * rename something, and this vault has 174 broken references that started exactly that way.
 *
 * No `obsidian` import — see PLAN-V2.md §3.1.
 */

import { clockOf } from "../video/transcript";
import type { ReaderDocument, ReadingMark, SourceKind } from "../reader/document";

export type ReadingState = ReadingMark;

export interface LibraryEntry {
	/** Vault path of the `.reader` file, which is what opens. */
	path: string;
	title: string;
	notePath: string;
	/** Where the source lives, for the subtitle. */
	sourcePath: string;
	/** What kind of thing this is, which decides how progress reads. */
	kind: SourceKind;
	/** Seconds in, and total, for a video. Absent for everything else. */
	time?: number;
	duration?: number;
	page: number;
	pages?: number;
	clips: number;
	/** 0–1, or undefined when the page count is not known yet. */
	progress?: number;
	state: ReadingState;
	/**
	 * Read to the end, whatever category it currently sits in.
	 *
	 * Kept apart from `state` because reaching the last page is an observation and filing it
	 * as finished is a decision. Conflating the two is what made the shelf move things out
	 * from under you; now the observation only offers a button.
	 */
	reachedEnd: boolean;
	/** True when the state was set by hand rather than inferred. */
	marked: boolean;
	/** Epoch millis of the last change, for sorting. */
	modified: number;
}

export interface EntryInput {
	path: string;
	document: ReaderDocument;
	modified: number;
	/** Total pages, once the document has been opened at least once. */
	pages?: number;
	/**
	 * Whether reaching the end files a document as finished on its own.
	 *
	 * Off by default. Finishing the last page of a 900-paragraph transcript is not the same
	 * as being done with it, and a row that leaves the category you were working through is
	 * disruptive in a way that a row you have to tick is not.
	 */
	autoFinish?: boolean;
}

/**
 * How far through, 0–1.
 *
 * Time for a video, surfaces for everything else — the same reason `subtitleOf` splits: a
 * paragraph index and a playback clock do not agree, and the clock is the one that matches
 * what the bar looks like it is measuring.
 */
export function progressOf(o: {
	kind: SourceKind;
	page: number;
	pages?: number;
	time?: number;
	duration?: number;
}): number | undefined {
	if (o.kind === "video" && o.time !== undefined && o.duration !== undefined && o.duration > 0) {
		return Math.min(1, o.time / o.duration);
	}
	return o.pages && o.pages > 0 ? Math.min(1, o.page / o.pages) : undefined;
}

/** Read to the last surface. An observation about position, and nothing more. */
export function reachedEndOf(page: number, pages: number | undefined): boolean {
	return pages !== undefined && pages > 0 && page >= pages;
}

/**
 * Reading state: what you said, or failing that what the position implies.
 *
 * A hand-set mark wins outright — the whole point of setting one is that the shelf stops
 * arguing. Otherwise the position and the clip count say everything, except that reaching the
 * end no longer files something as finished unless you have asked for that in settings.
 */
export function stateOf(
	page: number,
	pages: number | undefined,
	clips: number,
	options: { marked?: ReadingMark; autoFinish?: boolean } = {},
): ReadingState {
	if (options.marked !== undefined) return options.marked;
	if (options.autoFinish === true && reachedEndOf(page, pages)) return "finished";
	// Page one with nothing clipped is a document you opened and did not start.
	return page > 1 || clips > 0 ? "reading" : "unread";
}

export function toEntry({ path, document, modified, pages, autoFinish }: EntryInput): LibraryEntry {
	const page = Math.max(1, document.view?.surface ?? 1);
	const clips = Object.keys(document.clips ?? {}).length;
	const marked = document.state;

	const time = document.view?.time;
	const duration = document.view?.duration;

	return {
		path,
		title: titleOf(path),
		notePath: document.notePath,
		sourcePath: document.source.path,
		kind: document.source.kind,
		time,
		duration,
		page,
		pages,
		clips,
		progress: progressOf({ kind: document.source.kind, page, pages, time, duration }),
		state: stateOf(page, pages, clips, { marked, autoFinish }),
		reachedEnd: reachedEndOf(page, pages),
		marked: marked !== undefined,
		modified,
	};
}

/** The document's name, without its folder or extension. */
export function titleOf(path: string): string {
	return (path.split("/").pop() ?? path).replace(/\.reader$/, "");
}

export type SortKey = "recent" | "title" | "progress";

export function sortEntries(entries: readonly LibraryEntry[], by: SortKey): LibraryEntry[] {
	const out = [...entries];

	switch (by) {
		case "title":
			return out.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
		case "progress":
			// Furthest through first, and anything unstarted last rather than tied at zero.
			return out.sort((a, b) => (b.progress ?? -1) - (a.progress ?? -1));
		default:
			return out.sort((a, b) => b.modified - a.modified);
	}
}

/**
 * Filter by a typed query.
 *
 * Matches the title and the source path, so "binf" finds the deck and "workbook" finds the
 * file even when the note was renamed.
 */
export function filterEntries(entries: readonly LibraryEntry[], query: string): LibraryEntry[] {
	const needle = query.trim().toLowerCase();
	if (needle === "") return [...entries];

	return entries.filter(
		(entry) =>
			entry.title.toLowerCase().includes(needle) ||
			entry.sourcePath.toLowerCase().includes(needle),
	);
}

/**
 * A short line under the title: where it is up to, and how much has come out of it.
 *
 * A video is measured in time, not pages. Its "pages" are transcript paragraphs cut on a
 * 30-second grid, so `p12 of 90` says nothing you would recognise about a talk you half
 * watched; `6:04 of 45:12` is the same fact in the units the thing is actually made of.
 */
export function subtitleOf(entry: LibraryEntry): string {
	const parts: string[] = [];

	if (entry.kind === "video" && entry.time !== undefined) {
		parts.push(
			entry.duration !== undefined && entry.duration > 0
				? `${clockOf(entry.time)} of ${clockOf(entry.duration)}`
				: clockOf(entry.time),
		);
	} else if (entry.pages !== undefined) parts.push(`p${entry.page} of ${entry.pages}`);
	else if (entry.page > 1) parts.push(`p${entry.page}`);

	if (entry.clips > 0) parts.push(`${entry.clips} clip${entry.clips === 1 ? "" : "s"}`);

	return parts.join(" · ");
}

/** How many documents sit in each state. The shelf leads with these. */
export function countsByState(entries: readonly LibraryEntry[]): Record<ReadingState, number> {
	const counts: Record<ReadingState, number> = { unread: 0, reading: 0, finished: 0 };
	for (const entry of entries) counts[entry.state]++;
	return counts;
}

/** Entries in one state, or all of them. */
export function ofState(
	entries: readonly LibraryEntry[],
	state: ReadingState | "all",
): LibraryEntry[] {
	return state === "all" ? [...entries] : entries.filter((entry) => entry.state === state);
}

/**
 * The one to open next, for a given state.
 *
 * Most recently touched first for something in progress — that is the thing you put down and
 * meant to come back to. Oldest first for unread, so a queue drains from the bottom instead of
 * burying everything under whatever arrived last; after an import of 2,000 documents, "newest
 * unread" would mean the same handful forever.
 */
export function nextToOpen(
	entries: readonly LibraryEntry[],
	state: Exclude<ReadingState, "finished">,
	exclude?: string,
): LibraryEntry | undefined {
	const candidates = entries.filter((entry) => entry.state === state && entry.path !== exclude);
	if (candidates.length === 0) return undefined;

	const by = state === "reading" ? (a: LibraryEntry, b: LibraryEntry) => b.modified - a.modified
		: (a: LibraryEntry, b: LibraryEntry) => a.modified - b.modified;

	return [...candidates].sort(by)[0];
}
