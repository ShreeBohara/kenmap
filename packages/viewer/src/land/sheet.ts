import { CODE_FONT, sizeFor } from "./letters";
import { CHAR, LINE } from "./place";

/** Texture units taken by the land are 0 to 4, see scene.ts. */
export const SHEET = 5;
/** Different letters at the same time. A file with more of them shows a dot for the rest. */
const MOST = 1024;

/**
 * One picture per letter, all in a stack on the graphics card. They are drawn at the size of the
 * page, so at the end of the way down every pixel of the map is one of the page.
 */
export class Sheet {
  private readonly layers = new Map<string, number>();
  private readonly texture: WebGLTexture;
  private readonly context: CanvasRenderingContext2D | null;
  private readonly w: number;
  private readonly h: number;
  private readonly most: number;
  private stale = true;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly dpr: number,
  ) {
    this.w = Math.round(CHAR * dpr);
    this.h = Math.round(LINE * dpr);
    this.most = Math.min(MOST, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) as number);
    this.texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + SHEET);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
    const levels = Math.floor(Math.log2(this.h)) + 1;
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.R8, this.w, this.h, this.most);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = this.w;
    canvas.height = this.h;
    this.context = canvas.getContext("2d", { willReadFrequently: true });
    // Layer 0 stays empty: a space. Layer 1 stands for letters that have no room.
    this.layers.set(" ", 0);
    this.draw(" ", 0);
    this.layers.set("·", 1);
    this.draw("·", 1);
  }

  readonly of = (letter: string): number => {
    const known = this.layers.get(letter);
    if (known !== undefined) return known;
    if (this.layers.size >= this.most) return 1;
    const layer = this.layers.size;
    this.layers.set(letter, layer);
    this.draw(letter, layer);
    return layer;
  };

  private draw(letter: string, layer: number) {
    const { context: c, gl, w, h, dpr } = this;
    if (!c) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.font = `${sizeOfCode()}px ${CODE_FONT}`;
    c.fillStyle = "#fff";
    const box = c.measureText("0");
    // The browser puts the text of the page into the middle of its line in the same way.
    const [up, down] = [
      Math.round(box.fontBoundingBoxAscent),
      Math.round(box.fontBoundingBoxDescent),
    ];
    c.fillText(letter, 0, Math.floor((LINE - up - down) / 2) + up);
    const all = c.getImageData(0, 0, w, h).data;
    const one = new Uint8Array(w * h);
    for (let i = 0; i < one.length; i++) one[i] = all[4 * i + 3] ?? 0;
    gl.activeTexture(gl.TEXTURE0 + SHEET);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage3D(
      ...([gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, w, h, 1] as const),
      ...([gl.RED, gl.UNSIGNED_BYTE, one] as const),
    );
    this.stale = true;
  }

  /** Makes the smaller copies of new letters. Call it before drawing with them. */
  ready() {
    if (!this.stale) return;
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + SHEET);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    this.stale = false;
  }
  dispose() {
    this.gl.deleteTexture(this.texture);
  }
}

let size = 0;
/** The font size at which the letters of the page are CHAR wide. */
export function sizeOfCode(): number {
  size ||= sizeFor(CHAR);
  return size;
}
