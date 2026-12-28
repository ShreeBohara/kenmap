import { INKS, PAGE } from "../letters";
import { COMMON } from "./common";
import { LETTERS_AT, LETTERS_FROM, LINES } from "./fields";

/** The letters of one file. They are drawn last, over the fog, so that nothing smudges them. */
export const LETTER_FRAGMENT = `${COMMON}${LINES}
precision highp usampler2D;
precision highp sampler2DArray;
uniform usampler2D uCells;    // for every character its letter and its colour
uniform sampler2DArray uSheet;
uniform ivec2 uWide;          // characters per line in the table, lines side by side
uniform float uRead;          // 0 to 1 while the letters of this file arrive
uniform int uSkip;            // leave this column out, because the page shows its letters. -2: none
uniform int uOnly;            // draw just this column, with its thread, over the veil. -1: all of them
const vec3 INKS[4] = vec3[4](${INKS.map(([, ...rgb]) => `vec3(${rgb.map((v) => v.toFixed(3)).join(",")})`).join(", ")});
void main() {
  vec2 per = landPerPixel();
  Line l = lineAt(per);
  float cssHigh = l.high / uDpr;
  float read = uRead * smoothstep(${LETTERS_FROM}, ${LETTERS_AT}, cssHigh);
  int column = int(floor(l.across)), line = int(l.at);
  int own = int(floor((vAt.x - vText.x) / (vText.w * vText.z)));
  if (own == uSkip) discard;
  if (uOnly >= 0) {
    if (own != uOnly) discard;
    vec2 ground = fogAndHaze(furrow(l.at, 0));
    vec3 who = vec3(0.900, 0.945, 0.950) * ground.x + vec3(0.470, 0.570, 0.620) * ground.y + vec3(0.400, 0.600, 0.340) * max(1.0 - ground.x - ground.y, 0.0);
    if (l.text && l.across > -2.25 && l.across < -1.50) { colour = vec4(who, 0.85 * uKnown); return; }
  }
  if (read <= 0.0 || !l.text || column < 0 || column >= uWide.x) discard;
  uvec4 cell = texelFetch(uCells, ivec2((line % uWide.y) * uWide.x + column, line / uWide.y), 0);
  if (cell.r == 0u) discard;
  vec2 across = vec2(per.x / vText.z, 0.0), down = vec2(0.0, 1.0 / l.high);
  float ink = textureGrad(uSheet, vec3(fract(l.across), fract(l.row), float(cell.r)), across, down).r;
  // Small letters are mostly edge and would look dim.
  ink = min(ink * mix(1.7, 1.0, smoothstep(7.0, 17.0, cssHigh)), 1.0);
  // A line that is too long for its column fades out at the end.
  float room = vText.w - 3.0;
  ink *= 1.0 - smoothstep(room - 5.0, room - 0.5, l.across);
  colour = vec4(INKS[int(cell.g)], ink * read);
}`;

/** The ground of the page. It is as dark as in land.css, so that the page can take over unseen. */
export const VEIL_FRAGMENT = `${COMMON}
uniform vec2 uColumn;         // left and right side of the column, in pixels
uniform float uOpen;          // 0 to 1
out vec4 colour;
void main() {
  float x = gl_FragCoord.x;
  float outside = max(uColumn.x - x, x - uColumn.y);
  // The front runs from the column to the farther side of the window, with a soft edge.
  float far = max(uColumn.x, uView.x - uColumn.y) + 160.0 * uDpr;
  float front = uOpen * far - outside;
  float side = smoothstep(0.0, 160.0 * uDpr, front);
  colour = vec4(vec3(${PAGE.map((v) => v.toFixed(4)).join(", ")}), outside <= 0.0 ? smoothstep(0.0, 1.0, uOpen) : side);
}`;
