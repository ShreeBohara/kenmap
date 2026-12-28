import type { Source } from "../source";
import { MARGIN, TAB } from "./place";
import { COMMENT, colours, KEYWORD, PLAIN, TEXT } from "./syntax";

/**
 * The letters of one file as a table for the graphics card. Every line begins at a multiple of
 * `wide`, so that the shader finds a character without searching. Two numbers per character: which
 * letter of the sheet, and its colour.
 */
export interface Letters {
  cells: Uint16Array;
  /** Characters per line in the table, and lines side by side in the texture. */
  wide: number;
  across: number;
  rows: number;
}

/** Entries side by side in the texture. Every graphics card for WebGL2 can hold this many. */
const TEXTURE = 2048;

/** `pitch`: the width of a column on the land. What is longer fades out at its edge. */
export function setLetters(
  lines: readonly string[],
  language: string,
  pitch: number,
  sheet: { of: (letter: string) => number },
): Letters {
  let longest = 1;
  for (const line of lines) {
    let width = line.length;
    if (width < pitch && line.includes("\t")) width += (TAB - 1) * line.split("\t").length;
    longest = Math.max(longest, width);
  }
  const wide = Math.max(1, Math.min(longest, Math.ceil(pitch) - MARGIN));
  const across = Math.max(1, Math.floor(TEXTURE / wide));
  const rows = Math.max(1, Math.ceil(lines.length / across));
  const cells = new Uint16Array(TEXTURE * rows * 2);
  const colour = colours(language);
  const kinds = new Uint8Array(wide);
  lines.forEach((line, i) => {
    const parts = colour(line);
    kinds.fill(PLAIN);
    for (const [from, to, kind] of parts) if (from < wide) kinds.fill(kind, from, to);
    const start = 2 * (Math.floor(i / across) * TEXTURE + (i % across) * wide);
    let column = 0;
    let at = 0;
    for (const letter of line.length > 2 * wide ? line.slice(0, 2 * wide) : line) {
      if (column >= wide) break;
      if (letter === "\t") column += TAB;
      else {
        if (letter !== " " && letter !== "\r") {
          cells[start + 2 * column] = sheet.of(letter);
          cells[start + 2 * column + 1] = kinds[at] ?? PLAIN;
        }
        column++;
      }
      at += letter.length;
    }
  });
  return { cells, wide, across, rows };
}
export const LETTERS_WIDE = TEXTURE;

/** The colours on the map (0 to 1) and on the page. land.css has the same ones as --code-…. */
export const INKS = [
  [PLAIN, 0.93, 0.945, 0.92],
  [COMMENT, 0.6, 0.695, 0.68],
  [KEYWORD, 0.96, 0.745, 0.48],
  [TEXT, 0.64, 0.835, 0.68],
] as const;

/** The ground of the page, --page in land.css. */
export const PAGE = [14 / 255, 33 / 255, 30 / 255] as const;

export const linesOf = (source: Source | undefined) =>
  source && "lines" in source ? source.lines : null;

/** The font for code. Every system brings one, and the map and the page have to use the same. */
export const CODE_FONT =
  'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

/** The font size at which a character of CODE_FONT is exactly `wide` pixels wide. */
export function sizeFor(wide: number): number {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return wide / 0.6;
  c.font = `100px ${CODE_FONT}`;
  return (100 * wide) / c.measureText("0".repeat(50)).width / 0.02;
}
