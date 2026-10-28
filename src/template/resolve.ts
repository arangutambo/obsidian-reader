/**
 * Which template a document gets, and where its note is filed.
 *
 * The problem this exists for, in the user's words: with a sync plugin "everything arrives in
 * my vault pretty much the same". A YouTube cooking video, a journal paper and a newsletter
 * essay are not the same kind of thing and should not land as the same empty note — the note
 * is what survives after the source is thrown away, so it is the thing that has to arrive
 * already shaped.
 *
 * Two levels, because one is not enough and three is too many:
 *
 *  - **Kind** is what the reader already knows for free — pdf, epub, video, html.
 *  - **Subgroups** are what only the reader's owner knows. A PDF is a paper, a textbook or a
 *    lecture deck; a video is an interview, a recipe or a lecture. Nothing in the file says
 *    which, so a rule either recognises it by where it came from (`youtube.com`, a journal
 *    host, a filename) or it is the default for its kind and you move a document by hand.
 *
 * First match wins, in the order the rules are listed. That is the whole algorithm: it is
 * predictable, it lets a specific rule sit above a general one, and it never asks the user to
 * reason about scoring. A rule with no patterns is the fallback for its kinds, so the usual
 * arrangement is a few specific rules over one catch-all per kind.
 *
 * No `obsidian` import — see PLAN-V2.md §3.1.
 */

import type { SourceKind } from "../reader/document";

export interface TemplateRule {
	/** Stable across renames, so a document can record which rule shaped it. */
	id: string;
	/** What the user calls it: "Paper", "Recipe", "Podcast". */
	name: string;
	/** Kinds this can apply to. Empty means any kind. */
	kinds: SourceKind[];
	/**
	 * Substrings looked for in the source URL and the file name, case-insensitively.
	 *
	 * Empty makes the rule the default for its kinds. Substrings rather than globs or regular
	 * expressions: the thing being matched is a host or a file name, "youtube.com" is what
	 * someone would actually type, and a bad regex is a silent misfile.
	 */
	patterns: string[];
	/** Vault path to the note template. Empty uses the built-in scaffold. */
	template: string;
	/** Folder for the note. Empty uses the configured sources folder. */
	folder: string;
}

/** What is known about a document at the moment its note is created. */
export interface DocumentFacts {
	kind: SourceKind;
	/** Where it came from, when anything recorded that. */
	url?: string;
	/** The source file's name, which for an imported document often carries the title. */
	fileName?: string;
}

/** Whether a rule is allowed to apply to this kind at all. */
function coversKind(rule: TemplateRule, kind: SourceKind): boolean {
	return rule.kinds.length === 0 || rule.kinds.includes(kind);
}

/**
 * Whether a rule recognises this document.
 *
 * A rule with no patterns recognises everything of its kinds — that is what makes it the
 * fallback. Blank patterns are ignored rather than treated as matching everything, because an
 * empty box in a settings list is someone part-way through typing, not a wildcard.
 */
function recognises(rule: TemplateRule, facts: DocumentFacts): boolean {
	const patterns = rule.patterns.map((p) => p.trim().toLowerCase()).filter((p) => p !== "");
	if (patterns.length === 0) return true;

	const haystack = `${facts.url ?? ""}\n${facts.fileName ?? ""}`.toLowerCase();
	return patterns.some((pattern) => haystack.includes(pattern));
}

/** The rule that shapes this document's note, or undefined for the built-in scaffold. */
export function resolveRule(
	rules: readonly TemplateRule[],
	facts: DocumentFacts,
): TemplateRule | undefined {
	return rules.find((rule) => coversKind(rule, facts.kind) && recognises(rule, facts));
}

/** The rule a document was filed under by hand, if that rule still exists. */
export function ruleById(
	rules: readonly TemplateRule[],
	id: string | undefined,
): TemplateRule | undefined {
	if (id === undefined || id === "") return undefined;
	return rules.find((rule) => rule.id === id);
}

/**
 * The rule to use: what you chose, or failing that what the patterns say.
 *
 * A hand-filed document keeps its rule even when a new pattern would now claim it, for the
 * same reason a hand-set reading state beats the inferred one — re-deciding something the
 * user already decided is the behaviour that makes a tool untrustworthy.
 */
export function ruleFor(
	rules: readonly TemplateRule[],
	facts: DocumentFacts,
	chosenId?: string,
): TemplateRule | undefined {
	return ruleById(rules, chosenId) ?? resolveRule(rules, facts);
}

/** Where this document's note belongs, given the rule that claimed it. */
export function folderFor(rule: TemplateRule | undefined, sourcesFolder: string): string {
	const folder = rule?.folder.trim() ?? "";
	return folder === "" ? sourcesFolder : folder;
}

/** The rules that could apply to a kind, for a menu offering somewhere to move a document. */
export function rulesForKind(
	rules: readonly TemplateRule[],
	kind: SourceKind,
): TemplateRule[] {
	return rules.filter((rule) => coversKind(rule, kind));
}
