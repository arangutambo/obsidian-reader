import { describe, expect, it } from "vitest";

import { insertBulletInPageOrder, type ClipPosition } from "../../src/note/bullet";
import type { Clip } from "../../src/capture/types";
import type { Section } from "../../src/note/headings";

/**
 * Taking notes off a lecture deck, which is the job this has to do without fail.
 *
 * Modelled on a real session: a slide deck where every slide is its own outline entry, clips
 * are mostly dragged regions (pictures of a slide) rather than quotes, and some are parents —
 * so a later clip inherits depth 1 from one earlier in the note.
 *
 * The invariant these tests exist for is `noOrphanedIndent`. Markdown reads an indented line
 * with nothing to nest into as an **indented code block**: one tab is that syntax. An image
 * embed inside a code block is not an embed, it is literal text, so the picture never loads
 * and the line renders as a grey monospace box. That is exactly what shipped, and the only
 * workaround was to outdent every affected bullet by hand.
 */

let seq = 0;

function pictureOf(page: number, isParent = false, top = 0.1): Clip {
	seq += 1;
	const id = `01M${String(seq).padStart(23, "0")}`;
	return {
		id,
		documentId: "Sources/Lectorial.reader",
		kind: "image",
		created: "2026-09-22T01:00:00.000Z",
		assetPath: `Sources/_assets/Lectorial/p${page}-abc${seq}.png`,
		locator: { surface: { kind: "pdf-page", index: page }, rect: [0.1, top, 0.8, 0.6] },
		...(isParent ? { isParent: true } : {}),
	};
}

function quoteOf(page: number, text: string, isParent = false, top = 0.1): Clip {
	seq += 1;
	const id = `01M${String(seq).padStart(23, "0")}`;
	return {
		id,
		documentId: "Sources/Lectorial.reader",
		kind: "quote",
		created: "2026-09-22T01:00:00.000Z",
		text,
		locator: { surface: { kind: "pdf-page", index: page }, rect: [0.1, top, 0.8, 0.2] },
		...(isParent ? { isParent: true } : {}),
	};
}

/** One slide, one outline entry — which is what a deck's table of contents looks like. */
function slide(page: number, title: string): Section {
	return { title: `Slide ${page}: ${title}`, depth: 0, page };
}

interface Options {
	sections?: (page: number) => Section[];
	quoteStyle?: "blockquote" | "plain";
}

/** Build a note by clipping in the order given, through the real insertion path. */
function noteFrom(clips: Clip[], options: Options = {}): string {
	const seen = new Map<string, ClipPosition>();
	const positionAt = (blockId: string): ClipPosition | undefined => {
		for (const [id, position] of seen) {
			if (id.toLowerCase() === blockId) return position;
		}
		return undefined;
	};

	let body = "";
	for (const clip of clips) {
		const page = clip.locator?.surface.index ?? 1;
		const result = insertBulletInPageOrder(body, clip, positionAt, {
			sections: options.sections?.(page),
			quoteStyle: options.quoteStyle,
		});
		body = result.body;
		seen.set(clip.id, {
			page,
			top: clip.locator?.rect?.[1] ?? 0,
			left: clip.locator?.rect?.[0] ?? 0,
			...(clip.isParent === true ? { isParent: true } : {}),
		});
	}
	return body;
}

/**
 * Every indented line must have something above it to nest into.
 *
 * Returns the offending lines, so a failure names them instead of just saying false.
 */
function orphanedIndents(body: string): string[] {
	const lines = body.split("\n");
	const bad: string[] = [];

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (!/^\t/.test(line) || line.trim() === "") continue;

		let owner: string | undefined;
		for (let j = i - 1; j >= 0; j--) {
			const above = lines[j];
			if (above.trim() === "") continue;
			owner = above;
			break;
		}

		// A list item, or an indented continuation of one, can carry this line. A heading,
		// prose, or nothing at all cannot — markdown makes it a code block.
		if (owner !== undefined && (/^\t*[-*+] /.test(owner) || /^\t+\S/.test(owner))) continue;
		bad.push(`line ${i + 1}: ${JSON.stringify(line)} under ${JSON.stringify(owner ?? "(nothing)")}`);
	}

	return bad;
}

describe("taking notes off a lecture deck", () => {
	const withHeadings = { sections: (page: number) => [slide(page, "Something")] };

	it("never leaves an indented line markdown would read as a code block", () => {
		/*
		 * The reported failure, reduced: a parent early in the deck, then pictures on later
		 * slides. Each later picture inherits depth 1 and lands under a freshly written
		 * heading, where a tab makes it a code block rather than a bullet.
		 */
		const body = noteFrom(
			[
				quoteOf(7, "Single Cell Transcriptomics", true),
				pictureOf(8),
				pictureOf(9),
				pictureOf(16),
				pictureOf(35),
			],
			withHeadings,
		);

		expect(orphanedIndents(body)).toEqual([]);
	});

	it("keeps the image embed a bullet, so the picture actually renders", () => {
		const body = noteFrom([quoteOf(7, "a parent", true), pictureOf(35)], withHeadings);

		const embed = body.split("\n").find((l) => l.includes("p35-"));
		expect(embed).toBeDefined();
		// A leading tab here is the bug: it would be literal text inside a code block.
		expect(embed?.startsWith("- ![[")).toBe(true);
	});

	it("still nests a clip under a parent when the parent is directly above it", () => {
		// The clamp must not flatten everything — real nesting has to survive. The child sits
		// lower on the page than its parent, because a clip at the same spot is deliberately
		// not owned by it: see `depthFor`.
		const body = noteFrom([quoteOf(7, "the parent", true), quoteOf(7, "the child", false, 0.4)]);
		const lines = body.split("\n").filter((l) => l.includes("the child"));

		expect(lines[0].startsWith("\t")).toBe(true);
		expect(orphanedIndents(body)).toEqual([]);
	});

	it("nests under a parent whose quote runs over several lines", () => {
		/*
		 * A multi-line quote's later lines are indented continuations rather than bullets, so
		 * the walk back for an owner has to see through them to the bullet that started it.
		 */
		const body = noteFrom([
			quoteOf(7, "Single Cell Transcriptomics\nFundamentals", true),
			quoteOf(7, "the child", false, 0.4),
		]);

		expect(orphanedIndents(body)).toEqual([]);
		expect(body.split("\n").find((l) => l.includes("the child"))?.startsWith("\t")).toBe(true);
	});

	it("writes one heading per slide only when headings are on", () => {
		const on = noteFrom([pictureOf(8), pictureOf(9), pictureOf(16)], withHeadings);
		expect(on.match(/^## Slide /gm)).toHaveLength(3);

		// Off, a deck's clips are a plain list — twenty headings with one bullet each is the
		// wrong shape for slides, which is the whole reason this is a setting.
		const off = noteFrom([pictureOf(8), pictureOf(9), pictureOf(16)]);
		expect(off.match(/^## /gm)).toBeNull();
		expect(orphanedIndents(off)).toEqual([]);
	});

	it("leaves exactly one writing line, under the newest clip", () => {
		const body = noteFrom([pictureOf(8), pictureOf(9), pictureOf(16)], withHeadings);
		const writing = body.split("\n").filter((l) => /^\t+-[ \t]*$/.test(l));

		expect(writing).toHaveLength(1);
	});

	it("holds up across a whole lecture, clipped out of order", () => {
		/*
		 * What actually happens in a class: you clip the slide on screen, go back for one you
		 * missed, mark a section as a parent partway through, and keep going. Every ordering
		 * has to produce a note markdown can read.
		 */
		const clips = [
			pictureOf(35),
			quoteOf(15, "Single Cell Transcriptomics\nFundamentals", true),
			pictureOf(16),
			pictureOf(8),
			quoteOf(34, "Application #1 Cluster Annotation"),
			pictureOf(9),
			quoteOf(7, "Outline", true),
			pictureOf(31),
		];

		const body = noteFrom(clips, withHeadings);

		expect(orphanedIndents(body)).toEqual([]);
		// Nothing is lost on the way in.
		for (const clip of clips) {
			expect(body.toLowerCase()).toContain(clip.id.toLowerCase());
		}
	});

	it("puts the slides in reading order however they were clipped", () => {
        const body = noteFrom(
			[pictureOf(35), pictureOf(8), pictureOf(16), pictureOf(9)],
			withHeadings,
		);

		const order = [8, 9, 16, 35].map((p) => body.indexOf(`p${p}-`));
		expect(order.every((i) => i >= 0)).toBe(true);
		expect(order).toEqual([...order].sort((a, b) => a - b));
	});

	it("produces no stray blockquote marks when quotes are plain", () => {
		const body = noteFrom(
			[quoteOf(15, "Single Cell Transcriptomics\nFundamentals", true), pictureOf(16)],
			{ ...withHeadings, quoteStyle: "plain" },
		);

		expect(body).not.toMatch(/^\s*>/m);
		expect(body).toContain("Fundamentals");
		expect(orphanedIndents(body)).toEqual([]);
	});
});
