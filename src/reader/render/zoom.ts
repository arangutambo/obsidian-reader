/**
 * Display scale, and what a pinch does to it.
 *
 * Small enough to look trivial, and pure so it can be tested — the behaviour that makes a
 * zoom gesture feel right or wrong is entirely in these two functions, and neither needs a
 * running app to check.
 *
 * No `obsidian` import — see PLAN-V2.md §3.1.
 */

/**
 * The scale floor.
 *
 * 0.25 rather than 0.5 because a 16:9 slide at half size still does not fit a reading pane
 * with the outline panel open, and fitting a whole slide on screen — to read it, or to drag a
 * box around all of it — is the reason to zoom out at all.
 */
export const ZOOM_MIN = 0.25;

/** Past 4x a rasterised page is larger than any screen and pdf.js is doing needless work. */
export const ZOOM_MAX = 4;

/**
 * A scale the reader will accept.
 *
 * Rounded to three places because the scale is written into the `.reader` file, and an
 * unrounded float from a pinch would make every gesture a diff in a synced vault.
 */
export function clampZoom(next: number): number {
	if (!Number.isFinite(next)) return 1;
	return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(next.toFixed(3))));
}

/**
 * The most one wheel event may move the scale, as a signed exponent.
 *
 * A real trackpad reports single-digit deltas, so this never bites during an ordinary pinch.
 * It exists because the alternative is worse in two ways: `Math.exp` of a large delta
 * overflows to `Infinity`, and a scale of `Infinity` is not a scale — clamping it would have
 * to guess, and guessing 1 means a hard fling *resets* the zoom instead of pinning it to the
 * maximum. Bounding the exponent keeps the arithmetic finite, so the clamp never has to.
 *
 * It also stops a single flung event crossing the whole range, which is its own bug.
 */
const MAX_STEP = 0.5;

/**
 * How far a pinch moves the scale.
 *
 * Multiplicative, not additive. A fixed step is imperceptible at 400% and a jump at 25%,
 * whereas a constant *ratio* per unit of gesture feels identical at every scale — which is
 * what every browser's own pinch zoom does, and why pinching out and back in returns you to
 * where you started rather than drifting.
 *
 * `deltaY` is negative when pinching outwards (zoom in), matching the wheel convention that
 * Chromium reports a trackpad pinch through.
 */
export function zoomForPinch(current: number, deltaY: number): number {
	if (!Number.isFinite(deltaY)) return clampZoom(current);

	const step = Math.min(MAX_STEP, Math.max(-MAX_STEP, -deltaY * 0.01));
	return clampZoom(current * Math.exp(step));
}
