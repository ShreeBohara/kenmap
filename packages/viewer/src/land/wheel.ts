/**
 * One rule for the wheel: down goes down to the code and then on through the file, up goes back to
 * the first line and then up from the land. A pinch on a touchpad arrives as a wheel with Ctrl.
 * There, spreading the fingers goes down.
 */
type Turn = Pick<WheelEvent, "deltaY" | "deltaMode" | "ctrlKey">;

/** How far the wheel was turned, in pixels. Firefox may count in lines. */
export const pixelsOf = (e: Turn) => (e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY);

/** How much closer the map comes, in doublings. */
export function closer(e: Turn): number {
  const step = pixelsOf(e) * (e.ctrlKey ? -0.011 : 0.0026);
  return Math.min(0.9, Math.max(-0.9, step));
}

/** Turning up at the first line this far, in pixels, leaves the page. */
const ENOUGH = 140;
/** A pause this long, in milliseconds, and the count begins again. */
const PAUSE = 400;

/**
 * Decides when scrolling up leaves the page. A swipe on a touchpad rolls on by itself for a while.
 * If it reaches the first line with little left, the page stays open.
 */
export class Lift {
  private sum = 0;
  private last = Number.NEGATIVE_INFINITY;

  /** Returns true if this turn of the wheel leaves the page. */
  turn(e: Turn, atFirstLine: boolean, now: number): boolean {
    if (e.ctrlKey) return e.deltaY > 0;
    if (e.deltaY >= 0 || !atFirstLine || now - this.last > PAUSE) this.sum = 0;
    this.last = now;
    if (e.deltaY >= 0 || !atFirstLine) return false;
    this.sum -= pixelsOf(e);
    return this.sum >= ENOUGH;
  }
}
