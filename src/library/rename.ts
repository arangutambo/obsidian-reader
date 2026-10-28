/**
 * Renaming a document from the shelf.
 *
 * A row is three files that only look like one thing: the `.reader`, the note, and the source
 * itself. Renaming just the `.reader` would leave a row called one thing whose note is called
 * another, and renaming the note in Obsidian already leaves the `.reader` pointing at a path
 * that no longer exists — the sidecar stores both as plain vault paths.
 *
 * So a rename here moves all three and rewrites the sidecar. What it deliberately does *not*
 * move is a source outside the vault: `libraryPath` documents are someone's actual library of
 * originals, shared with Zotero and Calibre and Finder, and renaming a file there because a
 * row was retitled is well beyond what "rename" was asked to mean.
 *
 * The planning is separated from the doing so the interesting half is testable without a
 * vault, which is the same split `remove.ts` and `drop.ts` use.
 *
 * No `obsidian` import — see PLAN-V2.md §3.1.
 */

import { safeName } from "./drop";

export interface RenameInputs {
	readerPath: string;
	/** From the sidecar. May be empty if the pair was never completed. */
	notePath: string;
	/** From the sidecar. Absolute when the original lives outside the vault. */
	sourcePath: string;
	newTitle: string;
}

export interface RenameMove {
	from: string;
	to: string;
}

export interface RenamePlan {
	/** The title after cleaning, which is what every moved file is named. */
	title: string;
	reader: RenameMove;
	note?: RenameMove;
	source?: RenameMove;
	/** Why a file is being left where it is, for the confirmation to be honest about. */
	skipped: string[];
}

function folderOf(path: string): string {
	const cut = path.lastIndexOf("/");
	return cut === -1 ? "" : path.slice(0, cut);
}

function extensionOf(path: string): string {
	const name = path.slice(path.lastIndexOf("/") + 1);
	const dot = name.lastIndexOf(".");
	return dot <= 0 ? "" : name.slice(dot);
}

function inFolder(folder: string, name: string): string {
	return folder === "" ? name : `${folder}/${name}`;
}

/** Whether a path points outside the vault, and so is not ours to rename. */
function isExternal(path: string): boolean {
	return path.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(path);
}

/**
 * What renaming this document would move.
 *
 * Each file keeps its own folder and its own extension — only the stem changes. That matters
 * for the source: a document's `.html` deck lives in the decks folder while its note lives in
 * Sources, and a rename must not quietly relocate either of them.
 */
export function planRename(inputs: RenameInputs): RenamePlan {
	const title = safeName(inputs.newTitle);
	const skipped: string[] = [];

	const plan: RenamePlan = {
		title,
		reader: {
			from: inputs.readerPath,
			to: inFolder(folderOf(inputs.readerPath), `${title}.reader`),
		},
		skipped,
	};

	if (inputs.notePath !== "") {
		plan.note = { from: inputs.notePath, to: inFolder(folderOf(inputs.notePath), `${title}.md`) };
	}

	if (inputs.sourcePath === "") {
		// Nothing to move; the pair was never completed.
	} else if (isExternal(inputs.sourcePath)) {
		skipped.push("the original, which lives outside the vault");
	} else {
		plan.source = {
			from: inputs.sourcePath,
			to: inFolder(
				folderOf(inputs.sourcePath),
				`${title}${extensionOf(inputs.sourcePath)}`,
			),
		};
	}

	return plan;
}

/** The moves that actually change anything, so a no-op rename touches no files at all. */
export function movesIn(plan: RenamePlan): RenameMove[] {
	return [plan.source, plan.note, plan.reader]
		.filter((move): move is RenameMove => move !== undefined)
		.filter((move) => move.from !== move.to);
}

/** Whether the plan would do anything. */
export function isNoop(plan: RenamePlan): boolean {
	return movesIn(plan).length === 0;
}
