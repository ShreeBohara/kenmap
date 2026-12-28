import type { Field } from "./layout";

/**
 * Where a line is, on the land and on the page. Both use the same grid: at the end of the way down
 * a character is CHAR pixels wide and a line LINE pixels high, on the map as well as on the page.
 * That is why nobody sees the moment in which one takes over from the other.
 */
export const LINE = 18;
/** LINE / LEADING, so that the letters of the map and of the page have the same shape. */
export const CHAR = 8;
/** Empty characters at the left of a column. The thread that shows the ground runs in there. */
export const MARGIN = 3;
/** No line of a tab-indented file is drawn wider on the page than it is on the map. */
export const TAB = 4;

/** Lines count from 0 here. People see them count from 1. */
export function columnOfLine(field: Field, line: number) {
  const column = Math.min(field.cols - 1, Math.floor(line / field.rows));
  return { column, row: line - column * field.rows };
}

/** The upper left corner of a line's text on the land. */
export function placeOfLine(field: Field, line: number): [x: number, y: number] {
  const { column, row } = columnOfLine(field, line);
  return [
    field.tx + (column * field.pitch + MARGIN) * field.cw,
    field.ty + (row * field.th) / field.rows,
  ];
}

/** The line at a place on the land, or the closest one in the same column. */
export function lineAtPlace(field: Field, x: number, y: number): number {
  const last = field.parcel.lines - 1;
  // The last column can be shorter than the others, and may then not be the one that is closest.
  const columns = Math.floor(last / field.rows);
  const column = Math.floor((x - field.tx) / (field.pitch * field.cw));
  const row = Math.floor(((y - field.ty) / field.th) * field.rows);
  const inside = Math.min(field.rows - 1, Math.max(0, row));
  return Math.min(last, Math.min(columns, Math.max(0, column)) * field.rows + inside);
}

/** Where the text of the page begins, for a window of this width. */
export function pageLeft(w: number): number {
  return Math.round(Math.max(w < 720 ? 40 : 112, Math.min(320, (w - 800) / 2)));
}

/**
 * How far below the top of the window a line may lie when the page opens. The line under the
 * pointer stays where it is, but the first line never lies below the middle of the window, and
 * there is always code to see.
 */
export function restFor(line: number, lines: number, y: number, h: number): number {
  const first = Math.min(y - line * LINE, h * 0.42);
  const last = first + lines * LINE;
  const lifted = last < h * 0.3 ? first + h * 0.3 - last : first;
  return Math.round(lifted + line * LINE);
}
