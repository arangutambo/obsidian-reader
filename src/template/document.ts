/**
 * What a template can say about a document at the moment its note is created.
 *
 * Deliberately small, and deliberately honest about it. When a `.reader` pair is first made,
 * almost nothing is known: there is a file, a kind, a title taken from the file name, and —
 * for anything saved from the web — the URL it came from. There are no highlights yet, no
 * authors, no DOI, no abstract. Those arrive later, from an importer that actually has them.
 *
 * So the names here are a subset of `variables.ts`, spelled identically. A template written
 * against the Zotero-compatible contract works unchanged; the fields nothing knows yet simply
 * render empty, because the environment is built with `throwOnUndefined: false`. That is the
 * point — one template can serve a paper imported from Zotero and the same paper dropped in
 * as a loose PDF, and the second one just has more blanks to fill in by hand.
 *
 * No `obsidian` import — see PLAN-V2.md §3.1.
 */

import type { SourceKind } from "../reader/document";

export interface DocumentTemplateVariables {
	title: string;
	url: string;
	/** `pdf`, `epub`, `video` or `html`, for a template that branches on it. */
	kind: SourceKind;
	/** The subgroup that claimed this document, e.g. "Paper". Empty when none did. */
	group: string;
	reader: {
		sourceType: SourceKind;
		sourcePath: string;
		notePath: string;
		/** Where the file itself lives, as a wiki link target. */
		sourceLink: string;
		group: string;
		importedAt: string;
		/** ISO date, for a `date-read`-style field. */
		date: string;
		year: string;
	};
	/** Spelled as the Zotero contract spells it, so shared templates keep working. */
	itemType: string;
	year: string;
}

export interface DocumentFactsForTemplate {
	title: string;
	kind: SourceKind;
	sourcePath: string;
	notePath: string;
	url?: string;
	group?: string;
	now?: Date;
}

/** How a kind reads as a CSL-ish item type, for templates that write `type:`. */
const ITEM_TYPE: Record<SourceKind, string> = {
	pdf: "document",
	epub: "book",
	video: "motionPicture",
	html: "webpage",
};

export function documentVariables(facts: DocumentFactsForTemplate): DocumentTemplateVariables {
	const now = facts.now ?? new Date();
	const date = now.toISOString().slice(0, 10);
	const group = facts.group ?? "";

	return {
		title: facts.title,
		url: facts.url ?? "",
		kind: facts.kind,
		group,
		reader: {
			sourceType: facts.kind,
			sourcePath: facts.sourcePath,
			notePath: facts.notePath,
			sourceLink: facts.sourcePath,
			group,
			importedAt: now.toISOString(),
			date,
			year: date.slice(0, 4),
		},
		itemType: ITEM_TYPE[facts.kind],
		year: date.slice(0, 4),
	};
}
