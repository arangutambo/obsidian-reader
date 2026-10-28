import { describe, expect, it } from "vitest";

import { clampZoom, zoomForPinch, ZOOM_MAX, ZOOM_MIN } from "../../src/reader/render/zoom";

describe("clampZoom", () => {
	it("keeps a scale inside what the reader can render", () => {
		expect(clampZoom(0.01)).toBe(ZOOM_MIN);
		expect(clampZoom(99)).toBe(ZOOM_MAX);
		expect(clampZoom(1.5)).toBe(1.5);
	});

	it("lets a whole slide fit, which is the reason to zoom out", () => {
		// A 16:9 slide at 50% still overflows a pane with the outline open.
		expect(ZOOM_MIN).toBeLessThanOrEqual(0.25);
		expect(clampZoom(0.25)).toBe(0.25);
	});

	it("rounds, because the scale is written into a synced file", () => {
		// An unrounded float would make every frame of a pinch a diff in the vault.
		expect(clampZoom(1.23456789)).toBe(1.235);
		expect(String(clampZoom(2 / 3))).not.toContain("0.6666666");
	});

	it("survives nonsense rather than writing NaN into the document", () => {
		expect(clampZoom(Number.NaN)).toBe(1);
		expect(clampZoom(Number.POSITIVE_INFINITY)).toBe(1);
	});
});

describe("zoomForPinch", () => {
	it("zooms in when the gesture opens and out when it closes", () => {
		// Chromium reports a trackpad pinch as a wheel event; negative deltaY is outwards.
		expect(zoomForPinch(1, -10)).toBeGreaterThan(1);
		expect(zoomForPinch(1, 10)).toBeLessThan(1);
	});

	it("moves by the same ratio at every scale, so the gesture feels constant", () => {
		/*
		 * The property that makes this feel like a browser. An additive step is imperceptible
		 * at 400% and a jump at 25%; a constant ratio is neither.
		 */
		const low = zoomForPinch(0.5, -10) / 0.5;
		const high = zoomForPinch(2, -10) / 2;

		expect(low).toBeCloseTo(high, 2);
	});

	it("returns to where it started after pinching out and back", () => {
		const out = zoomForPinch(1, -25);
		expect(zoomForPinch(out, 25)).toBeCloseTo(1, 2);
	});

	it("never leaves the range, however hard the gesture is thrown", () => {
		/*
		 * A huge delta used to overflow `Math.exp` to Infinity, and an infinite scale is not a
		 * scale — the clamp fell back to 1, so a hard fling *reset* the zoom instead of pinning
		 * it. The per-event step is bounded now, so the arithmetic stays finite.
		 */
		expect(zoomForPinch(1, -100_000)).toBeGreaterThan(1);
		expect(zoomForPinch(1, -100_000)).toBeLessThanOrEqual(ZOOM_MAX);
		expect(zoomForPinch(1, 100_000)).toBeLessThan(1);
		expect(zoomForPinch(1, 100_000)).toBeGreaterThanOrEqual(ZOOM_MIN);
	});

	it("moves no more than one step per event, however hard it is thrown", () => {
		// A single flung event crossing the whole range is its own bug.
		const jumped = zoomForPinch(1, -100_000);
		expect(jumped).toBeLessThan(2);
	});

	it("still reaches the ends of the range over several events", () => {
		let zoom = 1;
		for (let i = 0; i < 40; i++) zoom = zoomForPinch(zoom, -40);
		expect(zoom).toBe(ZOOM_MAX);

		for (let i = 0; i < 80; i++) zoom = zoomForPinch(zoom, 40);
		expect(zoom).toBe(ZOOM_MIN);
	});

	it("stops rather than creeping once an end of the range is reached", () => {
		expect(zoomForPinch(ZOOM_MAX, -10)).toBe(ZOOM_MAX);
		expect(zoomForPinch(ZOOM_MIN, 10)).toBe(ZOOM_MIN);
	});

	it("ignores a delta that is not a number", () => {
		expect(zoomForPinch(1.5, Number.NaN)).toBe(1.5);
	});
});
