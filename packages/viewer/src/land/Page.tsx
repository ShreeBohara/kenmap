import {
  type CSSProperties,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { inert } from "../inert";
import type { Source } from "../source";
import type { Land } from "./data";
import type { Leaving } from "./engine";
import { linesOf } from "./letters";
import type { Landed } from "./mover";
import { CHAR, LINE, MARGIN, pageLeft } from "./place";
import { lineWords, runAt, runsOf } from "./runs";
import { sizeOfCode } from "./sheet";
import { COMMENT, colours, KEYWORD, type Part, TEXT } from "./syntax";
import { Lift } from "./wheel";

/** How wide the soft front of the opening page is, in pixels. */
const SOFT = 160;
/** Lines per block. Only blocks near the window get numbers, colours and their strip of ground. */
const BLOCK = 64;
/** The first line never lies higher than this, so that the path at the top doesn't cover it. */
const HEAD = 150;

export interface PageHandle {
  /** How far the page has grown out of its column, 0 to 1. */
  open(share: number): void;
  /** The map has taken the letters over. What only the page has fades out. */
  fade(): void;
  read(pixels: number): void;
  /** Leaves the page from the line that is being read. */
  leave(how: Leaving): void;
}

interface Props {
  ref: React.Ref<PageHandle>;
  path: string;
  landed: Landed;
  source: Source | undefined;
  land: Land | null;
  language: string;
  stage: { w: number; h: number };
  onReady: () => void;
  /** Where the line is now on which the page was opened, in pixels from the top of the window. */
  onMoved: (top: number) => void;
  /** The browser may keep sending a swipe to this page after it has been left. */
  onWheel: (e: WheelEvent) => void;
  onLeave: (line: number, top: number, how: Leaving) => void;
  onLine: (line: number) => void;
}

/** The code of one file as a document that scrolls. It begins exactly where the map has its lines. */
export function Page(props: Props) {
  const {
    ref,
    path,
    landed,
    source,
    land,
    language,
    stage,
    onReady,
    onMoved,
    onWheel,
    onLeave,
    onLine,
  } = props;
  const section = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const undress = useRef(() => {});
  const gone = useRef(false);
  const [current, setCurrent] = useState(landed.line);
  const { field } = landed;
  const left = pageLeft(stage.w);
  const lines = linesOf(source);
  const text = useMemo(() => lines?.map((line) => shown(line)) ?? [], [lines]);
  const runs = useMemo(() => runsOf(land, field.file, source), [land, field, source]);
  // The page opens with the line of the map in its place, whether or not there is code above it.
  const [head] = useState(() => Math.max(HEAD, landed.top - landed.line * LINE));
  const count = text.length;
  const tail = Math.max(stage.h * 0.55, stage.h - landed.top);

  // Until the page may open, only the map is seen. React must not touch this style again.
  useLayoutEffect(() => {
    if (section.current) section.current.style.maskImage = "linear-gradient(transparent)";
  }, []);
  // The blocks are plain text, one node each. React would need far too long for 37,000 lines.
  useLayoutEffect(() => {
    const [at, box] = [sheet.current, scroller.current];
    if (!at || !box || !count) return;
    const blocks: HTMLElement[] = [];
    for (let from = 0; from < count; from += BLOCK) {
      const block = document.createElement("div");
      const part = text.slice(from, from + BLOCK);
      block.className = "land-block";
      block.style.height = `${part.length * LINE}px`;
      block.textContent = part.join("\n");
      blocks.push(block);
    }
    at.replaceChildren(...blocks);
    const dresser = new Dresser(blocks, text, language, runs);
    const look = () => {
      dresser.dress(box.scrollTop - head, box.clientHeight);
      onMoved(head + landed.line * LINE - box.scrollTop);
    };
    box.scrollTop = head + landed.line * LINE - landed.top;
    look();
    box.addEventListener("scroll", look, { passive: true });
    undress.current = () => {
      box.removeEventListener("scroll", look);
      dresser.end();
    };
    return undress.current;
  }, [count, text, language, runs, head, landed, onMoved]);

  useEffect(() => {
    if (!source) return;
    scroller.current?.focus({ preventScroll: true });
    onReady();
  }, [source, onReady]);

  /** The line whose place in the window stays the same when the page is left. */
  const pointer = useRef(landed.top + LINE / 2);
  const lineNear = (y: number) => {
    const at = Math.floor(((scroller.current?.scrollTop ?? 0) + y - head) / LINE);
    return Math.max(0, Math.min(field.parcel.lines - 1, at));
  };
  const leave = (how: Leaving) => {
    const line = lineNear(Math.max(120, Math.min(stage.h - 140, pointer.current)));
    onLeave(line, head + line * LINE - (scroller.current?.scrollTop ?? 0), how);
  };
  useImperativeHandle(ref, () => ({
    open(share) {
      const at = section.current;
      if (!at) return;
      at.toggleAttribute("data-open", share >= 1);
      if (share >= 1) {
        at.style.maskImage = "";
        return;
      }
      // The same soft front as on the map, see VEIL_FRAGMENT in shaders/letters.ts.
      const from = left - MARGIN * CHAR;
      const to = from + field.pitch * CHAR;
      const front = share * (Math.max(from, stage.w - to) + SOFT);
      const black = `#000 ${Math.min(from, from - front + SOFT)}px ${Math.max(to, to + front - SOFT)}px`;
      const [first, last] = [from - Math.max(front, 0.1), to + Math.max(front, 0.1)];
      at.style.maskImage = `linear-gradient(to right, transparent ${first}px, ${black}, transparent ${last}px)`;
    },
    fade() {
      gone.current = true;
      undress.current();
      section.current?.setAttribute("data-gone", "");
    },
    read(pixels) {
      scroller.current?.scrollBy({ top: pixels, behavior: "instant" });
    },
    leave,
  }));

  const latest = useRef({ leave, onLine, onWheel });
  latest.current = { leave, onLine, onWheel };
  useEffect(() => {
    const at = section.current;
    const box = scroller.current;
    if (!at || !box) return;
    const end = new AbortController();
    const { signal } = end;
    const lift = new Lift();
    at.addEventListener(
      "wheel",
      (e) => {
        if (gone.current) {
          e.preventDefault();
          return latest.current.onWheel(e);
        }
        const first = box.scrollTop <= 0;
        const leaves = lift.turn(e, first, performance.now());
        if (e.ctrlKey || (first && e.deltaY < 0)) e.preventDefault();
        if (!leaves) return;
        latest.current.leave({ by: "wheel", doublings: -0.2, x: e.clientX, y: e.clientY });
      },
      { passive: false, signal },
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (gone.current || e.key !== "Escape" || document.querySelector("dialog[open]")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        latest.current.leave({ by: "key" });
      },
      { capture: true, signal },
    );
    return () => end.abort();
  }, []);

  const point = (y: number) => {
    if (gone.current) return;
    pointer.current = y;
    setCurrent(lineNear(y));
  };
  // The address follows once the reader pauses on a line.
  useEffect(() => {
    const wait = setTimeout(() => latest.current.onLine(current), 350);
    return () => clearTimeout(wait);
  }, [current]);

  const run = runAt(runs, current);
  const words = run && lineWords(run, source, current);
  const style = {
    "--left": `${left}px`,
    "--code-size": `${sizeOfCode()}px`,
    "--line": `${LINE}px`,
  } as CSSProperties;
  return (
    <section className="land-page" ref={section} style={style} aria-label={`Code of ${path}`}>
      <div
        className="land-scroll"
        ref={scroller}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling page has to take the arrow keys.
        tabIndex={0}
        onPointerMove={(e) => point(e.clientY)}
        onScroll={() => point(pointer.current)}
      >
        <div className="land-sheet" style={{ paddingTop: head, paddingBottom: tail }}>
          {run && count > 0 && (
            <div className="land-line" style={{ top: head + current * LINE }}>
              <aside>
                <b>{words?.what}</b>
                <span>
                  {words?.date}
                  {words?.commit && <code>{words.commit}</code>}
                </span>
              </aside>
            </div>
          )}
          <div className="land-code" ref={sheet} />
          {source && "reason" in source && <p className="land-reason">{source.reason}</p>}
        </div>
      </div>
    </section>
  );
}

/** A line as the page shows it: characters that are invisible or turn text around become visible. */
function shown(line: string): string {
  const text = line.endsWith("\r") ? line.slice(0, -1) : line;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: these are what it looks for.
  return /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/.test(
    text,
  )
    ? inert(text)
    : text;
}

const NAMES = {
  [COMMENT]: "land-comment",
  [KEYWORD]: "land-keyword",
  [TEXT]: "land-text",
} as const;
/** Clear, haze and fog, as the map paints them on the veil. */
const STRIP = ["rgb(89, 135, 78)", "rgb(104, 128, 139)", "rgb(197, 210, 210)"];

/**
 * Gives the blocks near the window their numbers, colours and ground. The colours are highlights:
 * the browser paints them without a single element, so the text stays one piece for selecting,
 * copying and searching.
 */
class Dresser {
  private readonly dressed = new Map<number, Array<[name: string, range: StaticRange]>>();
  private readonly parts: Part[][] = [];
  private readonly colour: (line: string) => Part[];

  constructor(
    private readonly blocks: readonly HTMLElement[],
    private readonly text: readonly string[],
    language: string,
    private readonly runs: ReturnType<typeof runsOf>,
  ) {
    this.colour = colours(language);
  }

  dress(top: number, height: number) {
    const high = BLOCK * LINE;
    const from = Math.max(0, Math.floor((top - height) / high));
    const to = Math.min(this.blocks.length - 1, Math.floor((top + 2 * height) / high));
    for (const i of this.dressed.keys()) if (i < from || i > to) this.undress(i);
    for (let i = from; i <= to; i++) if (!this.dressed.has(i)) this.dressOne(i);
  }

  private dressOne(i: number) {
    const block = this.blocks[i];
    const node = block?.firstChild;
    const first = i * BLOCK;
    const last = Math.min(this.text.length, first + BLOCK);
    const ranges: Array<[string, StaticRange]> = [];
    this.dressed.set(i, ranges);
    if (!block) return;
    block.dataset.numbers = Array.from({ length: last - first }, (_, k) => first + k + 1).join(
      "\n",
    );
    block.style.setProperty("--ground", this.ground(first, last));
    if (!node || !("highlights" in CSS)) return;
    // A comment may have begun above, so the lines are read in order, and each only once.
    while (this.parts.length < last)
      this.parts.push(this.colour(this.text[this.parts.length] ?? ""));
    let start = 0;
    for (let line = first; line < last; line++) {
      for (const [from, to, kind] of this.parts[line] ?? []) {
        const name = NAMES[kind as keyof typeof NAMES];
        const range = new StaticRange({
          ...{ startContainer: node, startOffset: start + from },
          ...{ endContainer: node, endOffset: start + to },
        });
        ranges.push([name, range]);
        const all = CSS.highlights.get(name) ?? new Highlight();
        CSS.highlights.set(name, all.add(range));
      }
      start += (this.text[line]?.length ?? 0) + 1;
    }
  }
  private undress(i: number) {
    for (const [name, range] of this.dressed.get(i) ?? []) CSS.highlights.get(name)?.delete(range);
    this.dressed.delete(i);
  }
  /** The strip beside the lines as one picture per block. */
  private ground(first: number, last: number): string {
    const stops: string[] = [];
    let line = first;
    while (line < last) {
      const run = runAt(this.runs, line);
      if (!run) return "none";
      const to = Math.min(last, run.to);
      const colour = STRIP[run.ground];
      stops.push(`${colour} ${(line - first) * LINE}px ${(to - first) * LINE}px`);
      line = Math.max(to, line + 1);
    }
    return `linear-gradient(${stops.join(", ")})`;
  }
  end() {
    for (const i of [...this.dressed.keys()]) this.undress(i);
  }
}
