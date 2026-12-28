import {
  type Camera,
  clamp,
  deepest,
  holding,
  isPhone,
  type Lens,
  lensAt,
  mix,
  type Path,
  pageZoom,
  route,
  type Stage,
  smooth,
  toLand,
  toScreen,
} from "./camera";
import type { Field, Layout, Placed } from "./layout";
import type { Parcel } from "./parcels";
import { LINE, lineAtPlace, pageLeft, placeOfLine, restFor } from "./place";

/** The most one click may magnify, in doublings. */
const STEP = 3.3;

/** The way down has ended on a line: its file is a page now, and the map lies still below it. */
export interface Landed {
  field: Field;
  /** Counted from 0. */
  line: number;
  /** Where the line is, in pixels from the top of the window. */
  top: number;
}

/** Moves the camera: flights, scrolling, dragging, and the rules that keep land in view. */
export class Mover {
  camera: Camera;
  lens: Lens;
  private readonly placed = new Map<Parcel, Placed>();
  private flight: { path: Path; end: Camera; t: number; ms: number; to?: Landed } | null = null;
  /** Scrolling: the zoom it is on its way to, and the place that stays under the pointer. */
  private zoom: { z: number; x: number; y: number; px: number; py: number } | null = null;
  /** The last stretch: a place of the file goes to its place on the page while the lines grow. */
  private landing: null | {
    to: Landed;
    /** The place on the land that is held, where it is in the window, and where it goes. */
    x: number;
    y: number;
    px: number;
    py: number;
    toX: number;
    toY: number;
    /** How fast it goes. From a standstill it starts slowly. */
    speed: number;
  } = null;
  landed: Landed | null = null;
  /** The view from which the page was opened. */
  private before: Camera | null = null;
  private held: { x: number; y: number; z: number; apart: number } | null = null;

  constructor(
    public layout: Layout,
    public stage: Stage,
    /** True if the person asked for less motion: every move is then a single step. */
    private readonly calm: () => boolean,
  ) {
    this.camera = { ...stage.home };
    this.lens = lensAt(this.camera.z, stage);
    this.setLayout(layout, stage);
  }

  /** A new window size. At home the camera stays at home, elsewhere it stays over the same file. */
  setLayout(layout: Layout, stage: Stage) {
    const wasHome = this.isHome();
    const [x, y] = this.middle();
    const old = wasHome || !this.layout.fields.length ? null : this.nearest(x, y);
    this.placed.clear();
    for (const p of [...layout.groups, ...layout.folders, ...layout.fields])
      this.placed.set(p.parcel, p);
    const now = old && this.placed.get(old.parcel);
    this.layout = layout;
    this.stage = stage;
    this.stop();
    if (this.landed) {
      const field = this.placed.get(this.landed.field.parcel) as Field | undefined;
      if (field) {
        this.landed = { ...this.landed, field };
        this.setCamera(this.cameraOf(this.landed));
        return;
      }
      this.landed = null;
    }
    if (old && now) {
      // Keep the same spot of the same file in the middle, at the same size.
      const z = this.camera.z + Math.log2(old.w / now.w);
      this.camera = holding(
        now.x + ((x - old.x) / old.w) * now.w,
        now.y + ((y - old.y) / old.h) * now.h,
        ...[stage.w / 2, stage.h / 2, Math.max(z, stage.home.z), stage],
      );
    } else this.camera = { ...stage.home };
    this.lens = lensAt(this.camera.z, stage);
  }

  isHome(): boolean {
    return this.camera.z < this.stage.home.z + 0.02;
  }
  isBusy(): boolean {
    return (
      this.flight !== null ||
      this.zoom !== null ||
      this.held !== null ||
      this.landing !== null ||
      this.sliding
    );
  }
  private sliding = false;

  stop() {
    this.flight = null;
    this.zoom = null;
    this.landing = null;
  }

  toLand(px: number, py: number) {
    return toLand(px, py, this.camera, this.lens, this.stage);
  }
  toScreen(x: number, y: number) {
    return toScreen(x, y, this.camera, this.lens, this.stage);
  }
  private middle() {
    return this.toLand(this.stage.w / 2, this.stage.h / 2);
  }
  private setCamera(camera: Camera) {
    this.camera = camera;
    this.lens = lensAt(camera.z, this.stage);
  }

  /** One step of whatever is under way. */
  move(seconds: number) {
    const { flight, zoom, landing } = this;
    if (this.landed) return;
    if (flight) {
      // Reduced motion may be switched on during a flight. Then it ends at once.
      flight.t = this.calm() ? 1 : Math.min(1, flight.t + (seconds * 1000) / flight.ms);
      const { t } = flight;
      const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      this.setCamera(t >= 1 ? { ...flight.end } : flight.path.at(eased));
      if (t >= 1) {
        this.flight = null;
        if (flight.to) this.touchDown(flight.to);
      }
      return;
    }
    if (landing) {
      // It keeps getting faster, or the last few pixels would take as long as all the others.
      landing.speed += 60 * seconds;
      const k = this.calm() ? 1 : 1 - Math.exp(-seconds * landing.speed);
      const floor = pageZoom(landing.to.field.cw, this.stage);
      const z = mix(this.camera.z, floor, k);
      landing.px = mix(landing.px, landing.toX, k);
      landing.py = mix(landing.py, landing.toY, k);
      const { x, y, px, py, toX, toY, to } = landing;
      this.setCamera(holding(x, y, px, py, z, this.stage));
      // Less than half a pixel at the far side of the window: nobody sees this step.
      if (Math.abs(floor - z) < 0.0006 && Math.hypot(px - toX, py - toY) < 0.4) this.touchDown(to);
      return;
    }
    if (zoom) {
      const before = this.camera.z;
      const k = this.calm() ? 1 : 1 - Math.exp(-seconds * 12);
      const done = Math.abs(zoom.z - before) < 0.0008;
      const z = done ? zoom.z : before + (zoom.z - before) * k;
      if (z > before) {
        // Coming down between two fields, drift towards the nearer one, so that every way down ends in code.
        const n = this.nearest(zoom.x, zoom.y);
        const pull = 1 - Math.exp(-(z - before) * 2.2);
        if (n) {
          zoom.x = mix(zoom.x, clamp(zoom.x, n.tx + n.tw * 0.02, n.tx + n.tw * 0.98), pull);
          zoom.y = mix(zoom.y, clamp(zoom.y, n.ty + n.th * 0.02, n.ty + n.th * 0.98), pull);
        }
      }
      this.setCamera(holding(zoom.x, zoom.y, zoom.px, zoom.py, z, this.stage));
      if (done) this.zoom = null;
    }
    this.keepOverLand(seconds);
  }

  /** Nobody should end up looking at empty water: slide back until there is land in view. */
  private keepOverLand(seconds: number) {
    this.sliding = false;
    if (this.held || this.landed) return;
    const { stage, lens, layout } = this;
    const { home } = stage;
    let { x, y } = this.camera;
    const halfW = stage.w / 2 / lens.scale;
    const halfH = stage.h / 2 / lens.scale;
    const t = smooth(0, 0.4, lens.t);
    x = clamp(x, Math.min(home.x, halfW * 0.88), Math.max(home.x, 1 - halfW * 0.88));
    y = clamp(
      y,
      Math.min(home.y, mix(home.y, halfH * 0.6, t)),
      Math.max(home.y, mix(home.y, layout.aspect - halfH * 0.6, t)),
    );
    const n = lens.t > 0.9 && !this.zoom ? this.nearest(x, y) : null;
    if (n) {
      const a = Math.min(n.tw / 2, halfW * 0.8);
      const b = Math.min(n.th / 2, halfH * 0.7);
      x = clamp(x, n.tx + a, n.tx + n.tw - a);
      y = clamp(y, n.ty + b, n.ty + n.th - b);
    }
    const [dx, dy] = [x - this.camera.x, y - this.camera.y];
    const pixels = Math.hypot(dx, dy) * lens.scale;
    if (pixels < 0.02) return;
    const k = this.calm() || pixels < 0.25 ? 1 : 1 - Math.exp(-seconds * 10);
    this.sliding = k < 1;
    this.camera = { ...this.camera, x: this.camera.x + dx * k, y: this.camera.y + dy * k };
  }

  /** The field at or closest to a place. */
  nearest(x: number, y: number): Field | null {
    let best: Field | null = null;
    let least = Number.POSITIVE_INFINITY;
    for (const f of this.layout.fields) {
      const dx = Math.max(f.x - x, 0, x - f.x - f.w);
      const dy = Math.max(f.y - y, 0, y - f.y - f.h);
      const d = dx * dx + dy * dy;
      if (d < least) [least, best] = [d, f];
    }
    return best;
  }
  /** How far down a place goes: until its own lines are as high as on the page. */
  private floorAt(x: number, y: number): number {
    const n = this.nearest(x, y);
    return n ? pageZoom(n.cw, this.stage) : this.stage.home.z;
  }

  /** The view in which the lines of the map lie exactly where the page has them. */
  private cameraOf({ field, line, top }: Landed): Camera {
    const { stage } = this;
    const [x, y] = placeOfLine(field, line);
    return holding(x, y, pageLeft(stage.w), top, pageZoom(field.cw, stage), stage);
  }
  private touchDown(to: Landed) {
    this.stop();
    this.setCamera(this.cameraOf(to));
    this.landed = to;
  }
  /** Goes down onto the line at a point of the window. `rolling`: the map is already on its way down. */
  land(px: number, py: number, rolling = false) {
    const [x, y] = this.toLand(px, py);
    const field = this.nearest(x, y);
    if (!field) return;
    const { stage, camera } = this;
    const line = lineAtPlace(field, x, y);
    const [left, first] = placeOfLine(field, line);
    // The same spot of the line stays under the pointer, not its upper edge.
    const high = field.th / field.rows;
    const part = clamp((y - first) / high, 0, 1);
    const top = restFor(line, field.parcel.lines, py - part * LINE, stage.h);
    const at = first + part * high;
    const [fromX, fromY] = this.toScreen(left, at);
    this.stop();
    this.before = camera;
    this.landing = {
      to: { field, line, top },
      ...{ x: left, y: at, px: fromX, py: fromY },
      ...{ toX: pageLeft(stage.w), toY: top + part * LINE },
      speed: rolling ? 12 : 0,
    };
  }
  /** Opens the page of a file from anywhere, as links do. */
  open(parcel: Parcel, line: number, atOnce: boolean) {
    const field = this.placed.get(parcel) as Field | undefined;
    if (!field || parcel.file === null) return;
    const last = Math.max(0, parcel.lines - 1);
    const at = clamp(line, 0, last);
    const top = restFor(at, parcel.lines, this.stage.h * 0.36, this.stage.h);
    const to = { field, line: at, top };
    this.landed = null;
    this.before = null;
    if (atOnce || this.calm()) {
      this.touchDown(to);
      return;
    }
    this.fly(this.cameraOf(to));
    if (this.flight) this.flight.to = to;
  }
  /** The page has scrolled before it hid the whole map. The map below goes along. */
  follow(top: number) {
    if (this.landed) this.setCamera(this.cameraOf({ ...this.landed, top }));
  }
  /** Leaves the page. The map is there again, with this line where the page had it. */
  takeOff(line: number, top: number) {
    if (!this.landed) return;
    this.setCamera(this.cameraOf({ ...this.landed, line, top }));
    this.landed = null;
  }
  /** Back up to where the page was opened, or as high above the line that was read last. */
  rise(line: number) {
    const { before, stage } = this;
    const field = this.nearest(this.camera.x, this.camera.y);
    if (!field) return;
    const [x, y] = placeOfLine(field, line);
    if (before) {
      const [px, py] = toScreen(x, y, before, lensAt(before.z, stage), stage);
      const seen = px > -60 && px < stage.w * 0.8 && py > stage.h * 0.12 && py < stage.h * 0.88;
      if (seen && before.z < this.camera.z - 0.5) return this.fly(before);
    }
    const high = Math.min(field.pitch * field.cw, stage.w / 2 ** deepest(field.cw, stage));
    this.fly({ x: x + high * 0.4, y, z: deepest(field.cw, stage) });
  }

  fly(to: Camera) {
    this.stop();
    const end = { ...to, z: Math.max(to.z, this.stage.home.z) };
    if (this.calm()) {
      this.setCamera(end);
      return;
    }
    const path = route(this.camera, end, this.stage.w);
    this.flight = { path, end, t: 0, ms: clamp(path.length * 560, 480, 2400) };
  }
  flyHome() {
    this.fly({ ...this.stage.home });
  }
  /** The view in which a piece of land fills the window. */
  private fit(p: Placed): Camera {
    const { w, h } = this.stage;
    const z = Math.min(
      Math.log2((w * 0.86) / p.w),
      Math.log2((h * (isPhone(w) ? 0.6 : 0.7)) / p.h),
      p.parcel.file === null ? Number.POSITIVE_INFINITY : deepest((p as Field).cw, this.stage),
    );
    return { x: p.x + p.w / 2, y: p.y + p.h / 2, z };
  }
  flyTo(parcel: Parcel) {
    const placed = this.placed.get(parcel);
    const to = placed && this.fit(placed);
    if (!to || to.z < this.stage.home.z + 0.25) this.flyHome();
    else this.fly(to);
  }

  /** The folders around a place and the file itself, from the outside in. */
  private chain(x: number, y: number): Placed[] {
    const out: Placed[] = [];
    for (let p: Parcel | null = this.nearest(x, y)?.parcel ?? null; p?.parent; p = p.parent) {
      const placed = this.placed.get(p);
      if (placed) out.unshift(placed);
    }
    return out;
  }
  /** What the middle of the window is in, as far as it fills the window. */
  inView(): Parcel[] {
    const [x, y] = this.middle();
    return this.chain(x, y)
      .filter((p) => this.fit(p).z <= this.camera.z + 0.5)
      .map((p) => p.parcel);
  }

  /** One click goes down one step: the next folder, the file, its lines. A huge file gets a stop halfway. */
  descend(px: number, py: number) {
    const [x, y] = this.toLand(px, py);
    const now = this.camera.z;
    for (const p of this.chain(x, y)) if (this.fit(p).z > now + 0.7) return this.flyTo(p.parcel);
    const n = this.nearest(x, y);
    if (!n) return;
    const floor = deepest(n.cw, this.stage);
    if (floor < now + 0.2) return this.land(px, py);
    const to = {
      x: clamp(x, n.tx, n.tx + n.tw),
      y: clamp(y, n.ty, n.ty + n.th),
      z: floor - now > STEP ? (floor + now) / 2 : floor,
    };
    this.fly(to);
  }
  ascend() {
    const [x, y] = this.middle();
    const now = this.camera;
    const field = this.nearest(x, y);
    const letters = field ? deepest(field.cw, this.stage) : now.z;
    if (now.z > letters + 0.5) return this.fly({ ...now, z: letters });
    const { home } = this.stage;
    const next = this.chain(x, y)
      .reverse()
      .find((p) => Math.max(this.fit(p).z, home.z) < now.z - 0.5);
    const z = next ? Math.max(this.fit(next).z, home.z) : home.z;
    if (now.z - z > STEP + 0.5) this.fly({ ...now, z: (now.z + z) / 2 });
    else if (next) this.flyTo(next.parcel);
    else this.flyHome();
  }

  /** Zooms by some doublings around a point of the window. */
  scroll(doublings: number, px: number, py: number) {
    // Whoever keeps scrolling down during the landing wants to go where it goes anyway.
    if (this.landed || (this.landing && doublings > 0)) return;
    this.flight = null;
    this.landing = null;
    const { zoom } = this;
    if (zoom?.px !== px || zoom.py !== py) {
      const [x, y] = this.toLand(px, py);
      this.zoom = { z: zoom?.z ?? this.camera.z, x, y, px, py };
    }
    const z = this.zoom;
    if (!z) return;
    // Never pull a view that is already deeper back up.
    const floor = Math.max(this.floorAt(z.x, z.y), Math.min(z.z, this.camera.z));
    z.z = clamp(z.z + doublings, this.stage.home.z, floor);
    if (doublings > 0 && z.z > floor - 0.02) this.land(px, py, true);
  }
  pan(dx: number, dy: number) {
    this.stop();
    const { x, y, z } = this.camera;
    this.camera = { x: x + dx / this.lens.scale, y: y + dy / this.lens.scale, z };
  }

  /** Takes hold of the land with one finger, or two that are `apart` pixels from each other. */
  grab(px: number, py: number, apart: number) {
    this.stop();
    const [x, y] = this.toLand(px, py);
    this.held = { x, y, z: this.camera.z, apart };
  }
  drag(px: number, py: number, apart: number) {
    const { held, stage } = this;
    if (!held) return;
    let { z } = this.camera;
    if (held.apart > 0 && apart > 0) {
      const floor = Math.max(this.floorAt(held.x, held.y), held.z);
      z = clamp(held.z + Math.log2(apart / held.apart), stage.home.z, floor);
    }
    this.setCamera(holding(held.x, held.y, px, py, z, stage));
  }
  letGo() {
    this.held = null;
  }
}
