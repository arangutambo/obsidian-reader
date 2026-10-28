import { describe, expect, it } from "vitest";

import { documentVariables } from "../../src/template/document";
import { render } from "../../src/template/engine";

const FACTS = {
	title: "On the connecting with community",
	kind: "html" as const,
	sourcePath: "Sources/_decks/On the connecting with community.html",
	notePath: "Sources/On the connecting with community.md",
	url: "https://thecreativeindependent.com/interviews/soft-power-vote/",
	group: "Article",
	now: new Date("2026-08-31T04:15:00Z"),
};

describe("documentVariables", () => {
	it("carries what is actually known when a pair is first made", () => {
		const v = documentVariables(FACTS);

		expect(v.title).toBe("On the connecting with community");
		expect(v.url).toBe("https://thecreativeindependent.com/interviews/soft-power-vote/");
		expect(v.kind).toBe("html");
		expect(v.group).toBe("Article");
		expect(v.reader.date).toBe("2026-08-31");
		expect(v.year).toBe("2026");
	});

	it("names an item type a citation template would recognise", () => {
		expect(documentVariables({ ...FACTS, kind: "epub" }).itemType).toBe("book");
		expect(documentVariables({ ...FACTS, kind: "video" }).itemType).toBe("motionPicture");
	});
});

describe("rendering a real template shape", () => {
	/** A static Templater-style template, which is what most of the user's are. */
	it("passes a template with no variables through untouched", () => {
		const template = "---\ntags: 🌌/📥/📹/🟥\ntype: video\nstatus: 🟥\n---\n# []()\n\nChannel/Person: \n";

		expect(render(template, documentVariables(FACTS) as never)).toBe(template);
	});

	it("fills the Zotero-contract names it can and leaves the rest blank", () => {
		/*
		 * The same template has to serve a paper imported from Zotero, which knows its authors
		 * and DOI, and the same paper dropped in as a loose PDF, which knows neither. The
		 * second one renders blanks rather than the word "undefined" or an exception.
		 */
		const template = [
			"---",
			'title: "{{title}}"',
			"year: {{year}}",
			"doi: {{doi}}",
			"url: {{url}}",
			"type: {{itemType}}",
			"---",
			"# {{title}}",
			">authors:: {{authors}}",
		].join("\n");

		const out = render(template, documentVariables({ ...FACTS, kind: "pdf" }) as never);

		expect(out).toContain('title: "On the connecting with community"');
		expect(out).toContain("year: 2026");
		expect(out).toContain("type: document");
		expect(out).toContain("doi: \n");
		expect(out).toContain(">authors:: ");
		expect(out).not.toContain("undefined");
	});

	it("survives the highlights loop before any highlight exists", () => {
		// The user's Paper template opens with `{% for annotation in annotations %}`, and at
		// pairing time there are no annotations at all. It must render empty, not throw.
		const template = [
			"## Highlights",
			"%% reader:begin highlights %%",
			"{% for annotation in annotations -%}",
			'- "{{annotation.annotatedText}}" ^hl-{{annotation.id}}',
			"{% endfor -%}",
			"%% reader:end highlights %%",
		].join("\n");

		const out = render(template, documentVariables(FACTS) as never);

		expect(out).toContain("%% reader:begin highlights %%");
		expect(out).toContain("%% reader:end highlights %%");
		expect(out).not.toContain("^hl-");
	});
});
