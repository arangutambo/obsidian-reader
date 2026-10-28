import { describe, expect, it } from "vitest";

import {
	folderFor,
	resolveRule,
	ruleFor,
	rulesForKind,
	type TemplateRule,
} from "../../src/template/resolve";

function rule(o: Partial<TemplateRule> & { id: string }): TemplateRule {
	return { name: o.id, kinds: [], patterns: [], template: "", folder: "", ...o };
}

/** The arrangement this is actually for: specific rules over one catch-all per kind. */
const RULES: TemplateRule[] = [
	rule({ id: "youtube", kinds: ["video"], patterns: ["youtube.com", "youtu.be"], template: "Templates/Input/Template Youtube Video.md" }),
	rule({ id: "podcast", kinds: ["video", "html"], patterns: ["overcast.fm", "podcast"], template: "Templates/Input/Template Podcast.md" }),
	rule({ id: "paper", kinds: ["pdf"], patterns: ["arxiv.org", "doi.org"], template: "Templates/Input/Template Paper.md", folder: "Sources/Papers" }),
	rule({ id: "book", kinds: ["epub", "pdf"], template: "Templates/Input/Template Non-Fiction Book.md" }),
	rule({ id: "article", kinds: ["html"], template: "Templates/Input/Article.md" }),
];

describe("resolveRule", () => {
	it("picks the rule whose pattern the source URL matches", () => {
		const found = resolveRule(RULES, { kind: "video", url: "https://www.youtube.com/watch?v=abc" });
		expect(found?.id).toBe("youtube");
	});

	it("matches on the file name too, for a document with no URL", () => {
		// An imported PDF often carries its provenance only in its name.
		const found = resolveRule(RULES, { kind: "pdf", fileName: "arxiv.org-2501.01234.pdf" });
		expect(found?.id).toBe("paper");
	});

	it("falls back to the catch-all for the kind when nothing matches", () => {
		const found = resolveRule(RULES, { kind: "pdf", fileName: "lecture-week-3.pdf" });
		expect(found?.id).toBe("book");
	});

	it("keeps a rule from claiming a kind it does not cover", () => {
		// "paper" is PDF-only; an EPUB from doi.org must not take the paper template.
		const found = resolveRule(RULES, { kind: "epub", url: "https://doi.org/10.1000/xyz" });
		expect(found?.id).toBe("book");
	});

	it("lets one rule cover several kinds", () => {
		expect(resolveRule(RULES, { kind: "html", url: "https://overcast.fm/x" })?.id).toBe("podcast");
		expect(resolveRule(RULES, { kind: "video", url: "https://overcast.fm/x" })?.id).toBe("podcast");
	});

	it("takes the first match, so a specific rule can sit above a general one", () => {
		/*
		 * Both `youtube` and `podcast` could claim this; order is the tie-break, and order is
		 * something the user can see and change rather than a score they have to model.
		 */
		const found = resolveRule(RULES, { kind: "video", url: "https://youtube.com/watch?v=a-podcast" });
		expect(found?.id).toBe("youtube");
	});

	it("is undefined when no rule covers the kind, so the built-in scaffold is used", () => {
		expect(resolveRule([rule({ id: "only-pdf", kinds: ["pdf"] })], { kind: "video" })).toBeUndefined();
		expect(resolveRule([], { kind: "html" })).toBeUndefined();
	});

	it("ignores a blank pattern rather than treating it as a wildcard", () => {
		// A half-typed box in a settings list must not silently claim every document.
		const half = [rule({ id: "half", kinds: ["html"], patterns: ["  ", ""] }), rule({ id: "real", kinds: ["html"] })];
		expect(resolveRule(half, { kind: "html", url: "https://example.com" })?.id).toBe("half");
	});

	it("matches case-insensitively, because a host is not case-sensitive", () => {
		expect(resolveRule(RULES, { kind: "video", url: "https://WWW.YouTube.COM/watch?v=a" })?.id).toBe("youtube");
	});
});

describe("ruleFor", () => {
	it("keeps the rule you filed a document under, over what the patterns say", () => {
		/*
		 * The same principle as a hand-set reading state: re-deciding something the user has
		 * already decided is what makes a tool untrustworthy. A YouTube lecture filed as
		 * "paper" stays a paper.
		 */
		const found = ruleFor(RULES, { kind: "video", url: "https://youtube.com/watch?v=a" }, "podcast");
		expect(found?.id).toBe("podcast");
	});

	it("falls back to matching when the chosen rule has since been deleted", () => {
		const found = ruleFor(RULES, { kind: "video", url: "https://youtube.com/watch?v=a" }, "deleted-rule");
		expect(found?.id).toBe("youtube");
	});

	it("falls back to matching when nothing was chosen", () => {
		expect(ruleFor(RULES, { kind: "html" }, undefined)?.id).toBe("article");
		expect(ruleFor(RULES, { kind: "html" }, "")?.id).toBe("article");
	});
});

describe("folderFor", () => {
	it("uses the rule's folder when it sets one", () => {
		expect(folderFor(RULES[2], "Sources")).toBe("Sources/Papers");
	});

	it("falls back to the sources folder", () => {
		expect(folderFor(RULES[0], "Sources")).toBe("Sources");
		expect(folderFor(undefined, "Sources")).toBe("Sources");
	});
});

describe("rulesForKind", () => {
	it("offers every rule that could apply, for a menu that moves a document", () => {
		expect(rulesForKind(RULES, "pdf").map((r) => r.id)).toEqual(["paper", "book"]);
		expect(rulesForKind(RULES, "video").map((r) => r.id)).toEqual(["youtube", "podcast"]);
	});

	it("includes a rule with no kinds, which applies to anything", () => {
		const any = [rule({ id: "any" }), rule({ id: "pdf-only", kinds: ["pdf"] })];
		expect(rulesForKind(any, "epub").map((r) => r.id)).toEqual(["any"]);
	});
});
