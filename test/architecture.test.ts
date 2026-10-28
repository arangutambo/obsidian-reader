import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Enforces PLAN.md §3.1, the structural rule the whole test strategy rests on:
 * the pure layers must never import from `obsidian`.
 *
 * Without it the anchoring engine — the riskiest code in the project — becomes untestable
 * outside a running Obsidian instance. The rule is easy to break by accident months from
 * now with a single convenience import, so it is asserted rather than remembered.
 */

const SRC = path.resolve(__dirname, "../src");

/** Layers that must stay free of any Obsidian dependency. */
const PURE_DIRS = ["core", "anchor", "template", "transport", "capture"];

/** Within source adapters, only row-mapping is pure; `db.ts` may touch the vault APIs. */
const PURE_ADAPTER_FILES = ["map.ts"];

/**
 * Individually pure files inside layers that are otherwise allowed to touch Obsidian.
 *
 * `reader/` renders into a live view and must import `obsidian`, but its model, its memory
 * budget and its rect maths are where the risk actually is — and none of that needs a running
 * app to be correct. Keeping these four testable in plain Node is what stops the riskiest
 * code in v2 from being verifiable only by opening Obsidian and squinting.
 */
const PURE_FILES = [
	"note/bullet.ts",
	"reader/document.ts",
	"reader/surface/surface.ts",
	"reader/render/virtualiser.ts",
	"reader/render/zoom.ts",
	"reader/gesture/region.ts",
];

function walk(dir: string): string[] {
	let out: string[] = [];
	let entries: string[];
	try {
		entries = readdirSync(dir);
	} catch {
		return out;
	}
	for (const entry of entries) {
		const full = path.join(dir, entry);
		if (statSync(full).isDirectory()) out = out.concat(walk(full));
		else if (full.endsWith(".ts")) out.push(full);
	}
	return out;
}

function pureFiles(): string[] {
	const files = PURE_DIRS.flatMap((dir) => walk(path.join(SRC, dir)));
	const adapters = walk(path.join(SRC, "sources")).filter((f) =>
		PURE_ADAPTER_FILES.includes(path.basename(f)),
	);
	const named = PURE_FILES.map((rel) => path.join(SRC, rel));
	return [...files, ...adapters, ...named];
}

const IMPORTS_OBSIDIAN = /(?:from\s+["']obsidian["']|require\(\s*["']obsidian["']\s*\))/;

/**
 * Strip comments before scanning for forbidden patterns.
 *
 * Without this, a comment *documenting* a banned form trips the very rule it explains —
 * which is exactly what happened the first time this test ran.
 */
function stripComments(source: string): string {
	return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

describe("architecture", () => {
	it("keeps the pure layers free of `obsidian` imports", () => {
		const offenders = pureFiles()
			.filter((file) => IMPORTS_OBSIDIAN.test(readFileSync(file, "utf8")))
			.map((file) => path.relative(SRC, file));

		expect(offenders).toEqual([]);
	});

	it("never imports a node builtin dynamically", () => {
		/*
		 * esbuild compiles a *static* import of an external module into `require("node:fs")`,
		 * which Electron resolves natively. A *dynamic* `await import("node:fs")` survives as a
		 * real ESM import, which the renderer treats as a URL fetch and Obsidian's
		 * app://obsidian.md origin turns into a CORS failure. This reached a real Obsidian
		 * window once; it does not get to happen twice.
		 *
		 * Defer evaluation by lazily importing the *local module* that holds the static
		 * imports, not by making the builtin import itself dynamic.
		 */
		const offenders = walk(SRC)
			.filter((file) => {
				// `typeof import("node:fs")` is a *type* position. It is erased before anything
				// runs, so it cannot become a URL fetch — and the guarded `require()` helper
				// uses it to keep the builtins typed. Only a real call is an offence.
				const source = stripComments(readFileSync(file, "utf8")).replace(
					/typeof\s+import\s*\(/g,
					"typeofImport(",
				);
				return /import\s*\(\s*["']node:/.test(source);
			})
			.map((file) => path.relative(SRC, file));

		expect(offenders).toEqual([]);
	});

	it("makes every module that needs node say so", () => {
		/*
		 * The builtins are imported statically, because every alternative is worse: a dynamic
		 * `import("node:fs")` becomes a URL fetch the `app://` origin refuses, and a guarded
		 * `require()` is reported twice by the community linter rather than once. The rule
		 * fires on the module's name, not on how it is reached, so no arrangement satisfies it.
		 *
		 * What can be guaranteed is the safety property underneath it: anything reaching for
		 * Node announces that at load, so a caller that loses its `Platform.isDesktopApp` check
		 * fails with a sentence instead of a mystery.
		 */
		const offenders = walk(SRC)
			.filter((file) => {
				const source = stripComments(readFileSync(file, "utf8"));
				const needsNode = /^import\s[^;]*from\s*["']node:/m.test(source);
				return needsNode && !/assertDesktop\(/.test(source);
			})
			.map((file) => path.relative(SRC, file));

		expect(offenders).toEqual([]);
	});

	it("never pulls the dev tools into shipped code", () => {
		/*
		 * `tools/` holds Node dry-run harnesses, and they import `node:fs` freely because they
		 * only ever run under Node. That is fine precisely because nothing in `src/` reaches
		 * them, so none of it is bundled into `main.js` — which is worth asserting rather than
		 * asserting in a comment, since a scanner reading the repository sees those imports and
		 * cannot tell the difference.
		 */
		const offenders = walk(SRC)
			.filter((file) => /from\s*["'][^"']*\/tools\//.test(stripComments(readFileSync(file, "utf8"))))
			.map((file) => path.relative(SRC, file));

		expect(offenders).toEqual([]);
	});

	it("never imports pdf.js into shipped code", () => {
		// `pdfjs-dist` is a devDependency used to exercise the extraction adapter against real
		// decks in Node. Production uses Obsidian's own bundled copy via window.pdfjsLib;
		// importing the package from src/ would silently add ~1 MB to every user's download.
		const offenders = walk(SRC)
			.filter((file) => /["']pdfjs-dist/.test(stripComments(readFileSync(file, "utf8"))))
			.map((file) => path.relative(SRC, file));

		expect(offenders).toEqual([]);
	});

	it("is actually scanning files, not passing vacuously", () => {
		// A rename that empties PURE_DIRS would otherwise make the test above meaningless.
		expect(pureFiles().length).toBeGreaterThan(0);
	});

	it("stubs every `obsidian` export that shipped code imports", () => {
		/*
		 * The stub is a silent single point of failure. `library/view.ts` extends `ItemView`,
		 * which the stub did not have; `main.ts` imports that view, `main.test.ts` imports
		 * `main.ts`, and so the entire plugin-lifecycle suite — including the guard against
		 * claiming `.pdf`, the crash that forced `.reader` to exist — failed at collection
		 * while the summary line still read all-green, because a file that never collects has
		 * no failing tests in it.
		 *
		 * Vitest does exit non-zero for that, which is the other half of the lesson: reading
		 * the tail of a piped run reports the status of `tail`.
		 */
		const imported = new Set<string>();

		for (const file of walk(SRC)) {
			const source = stripComments(readFileSync(file, "utf8"));

			// Values only. `import type` and an inline `type` marker are erased before the
			// module runs, and tsc already checks those against the real package's types.
			for (const [, names] of source.matchAll(/import\s*{([^}]*)}\s*from\s*["']obsidian["']/g)) {
				for (const raw of names.split(",")) {
					const entry = raw.trim();
					if (entry === "" || /^type\s/.test(entry)) continue;
					// `Foo as Bar` imports Foo.
					imported.add(entry.split(/\s+as\s+/)[0].trim());
				}
			}
		}

		const stub = readFileSync(path.resolve(__dirname, "stubs/obsidian.ts"), "utf8");
		const exported = new Set(
			[
				...stub.matchAll(
					/export\s+(?:abstract\s+|async\s+)*(?:class|function|const|let|var)\s+(\w+)/g,
				),
			].map((m) => m[1]),
		);

		expect(imported.size).toBeGreaterThan(5);
		expect([...imported].filter((name) => !exported.has(name)).sort()).toEqual([]);
	});

	it("never enables an Obsidian component through its DOM attribute", () => {
		/*
		 * Found in a real window: the Readwise import button rendered enabled, took the click,
		 * and did nothing.
		 *
		 * `ButtonComponent` keeps a `disabled` flag of its own, and its click listener opens
		 * with `if (this.disabled || !callback) return`. `setDisabled` moves that flag *and*
		 * `buttonEl.disabled`; clearing the attribute alone moves only half, which is precisely
		 * the state that looks fine and behaves broken. Obsidian's own code always pairs them.
		 *
		 * So: `setDisabled` is the only way to change it. Matching on the attribute name keeps
		 * this honest without needing a faithful component stub.
		 */
		const offenders: string[] = [];

		for (const file of walk(SRC)) {
			const source = stripComments(readFileSync(file, "utf8"));
			if (/(?:remove|toggle|set)Attribute\(\s*["']disabled["']/.test(source)) {
				offenders.push(path.relative(SRC, file));
			}
		}

		expect(offenders).toEqual([]);
	});

	/**
	 * The render path must not be gated on the PDF surface.
	 *
	 * `this.surface` is the PDF surface and nothing else. `goTo` is what advances the page
	 * window, and the window is what causes anything to be drawn — so a guard of
	 * `if (!surface) return` there means an EPUB and a saved article open to a blank pane with
	 * a correct status line underneath, which is exactly what shipped. Nothing else caught it:
	 * every piece is unit-tested and correct in isolation, and the bug was in the wiring.
	 */
	it("never gates the render path on the PDF surface alone", () => {
		const source = readFileSync(path.join(SRC, "reader/view.ts"), "utf8");

		const start = source.indexOf("private async goTo(");
		expect(start, "goTo has been renamed; this test needs updating").toBeGreaterThan(-1);

		const body = source.slice(start, source.indexOf("\n\tprivate ", start + 1));
		const guard = body.slice(0, body.indexOf("window.update("));

		expect(guard, "goTo returns early for every non-PDF document").not.toMatch(/this\.surface/);
	});

	/** Every document kind has to be able to report how many surfaces it has. */
	it("counts pages for every kind of document, not just PDFs", () => {
		const source = readFileSync(path.join(SRC, "reader/view.ts"), "utf8");

		const start = source.indexOf("private get pageTotal(");
		expect(start, "pageTotal is missing; page counts fall back to the PDF surface").toBeGreaterThan(-1);

		const body = source.slice(start, source.indexOf("}", start));
		for (const kind of ["this.surface", "this.epub", "this.web", "this.video"]) {
			expect(body, `pageTotal ignores ${kind}`).toContain(kind);
		}
	});

	/**
	 * The PDF text layer must not cover a section.
	 *
	 * It is `position: absolute; inset: 0`, so on a rendered article it became a transparent
	 * sheet over the whole document — 6,388px of it on one real interview. Every hit test
	 * landed on the sheet: image placeholders could not be clicked, so pictures never loaded,
	 * and nothing could be selected, which is the gesture the reader exists for. Confirmed with
	 * `elementFromPoint` over both a placeholder and a paragraph of body text.
	 */
	it("does not lay the PDF text layer over a rendered section", () => {
		const css = readFileSync(path.resolve(__dirname, "../src/styles/view.css"), "utf8");

		const rule = /\.reader-page\.is-section\s+\.reader-page-text\s*\{([^}]*)\}/.exec(css);
		expect(rule, "no rule stops the text layer covering a section").not.toBeNull();
		expect(rule?.[1]).toMatch(/display:\s*none|pointer-events:\s*none/);
	});

	/**
	 * A rename must close the document's tab before it moves anything.
	 *
	 * An open reader is a `TextFileView` holding the parsed sidecar in memory, and its
	 * debounced `requestSave` writes that copy back. Rewriting the sidecar underneath it is
	 * therefore silently undone: the first version of this feature left three correctly
	 * renamed files beside a sidecar still naming the old two, and the reader then reported a
	 * source that "may have been moved, renamed or deleted".
	 *
	 * The sidecar is also rewritten only after the files it names have landed, so it never
	 * names something that does not exist yet.
	 */
	it("closes the open tab before renaming a document's files", () => {
		const source = readFileSync(path.join(SRC, "main.ts"), "utf8");

		const start = source.indexOf("private async renameDocument(");
		expect(start, "renameDocument has been renamed; this test needs updating").toBeGreaterThan(-1);

		const body = source.slice(start, source.indexOf("\n\tprivate ", start + 1));

		const detach = body.indexOf("leaf.detach()");
		const rename = body.indexOf("renameFile(");
		const rewrite = body.indexOf("vault.modify(");

		expect(detach, "the tab is never closed, so its stale copy wins").toBeGreaterThan(-1);
		expect(detach).toBeLessThan(rename);
		expect(rename, "the sidecar is rewritten before the files it names have moved")
			.toBeLessThan(rewrite);
	});

	it("every file named in PURE_FILES exists", () => {
		// The named list is the half of the rule a rename can silently disable: a moved file
		// simply stops being scanned, and the suite still reports green. Assert them present
		// rather than skipping the missing ones.
		const missing = PURE_FILES.filter((rel) => !existsSync(path.join(SRC, rel)));
		expect(missing).toEqual([]);
	});
});
