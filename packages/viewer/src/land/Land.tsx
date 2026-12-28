import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Bundle } from "../bundle/data";
import type { Source } from "../source";
import { goTo, readAddress } from "./address";
import { Engine, type Outlook } from "./engine";
import type { GroundFacts, Tally } from "./ground";
import "./land.css";
import { LandInfo } from "./LandInfo";
import { Legend } from "./Legend";
import type { Landed } from "./mover";
import { Page, type PageHandle } from "./Page";
import type { Parcel } from "./parcels";
import { Sources } from "./sources";
import { useGroundFacts } from "./useGroundFacts";
import { details, sentence, spoken } from "./words";

/** The repository as land seen from the air. The engine draws; this puts the words around it. */
export function Land({ data, bundleUrl }: { data: Bundle; bundleUrl: URL }) {
  const { files, manifest } = data;
  const ground = useRef<HTMLCanvasElement>(null);
  const paper = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const [outlook, setOutlook] = useState<Outlook>({ path: [], depth: 0, still: false });
  const [info, setInfo] = useState(false);
  const sources = useMemo(
    () => new Sources(bundleUrl, files, manifest),
    [bundleUrl, files, manifest],
  );
  const [landed, setLanded] = useState<(Landed & { visit: number }) | null>(null);
  const visits = useRef(0);
  const [source, setSource] = useState<Source>();
  const page = useRef<PageHandle>(null);
  const [broken, setBroken] = useState<{ error: unknown } | null>(null);
  const { facts, land, reading, failed, stopped } = useGroundFacts(data, bundleUrl);
  // An error between two frames is out of React's sight. Thrown again here, it ends in Trouble.tsx.
  if (broken) throw broken.error;

  useEffect(() => {
    if (!ground.current || !paper.current) return;
    const made = new Engine(
      ...([ground.current, paper.current, files, setOutlook] as const),
      ...([(error: unknown) => setBroken({ error }), sources] as const),
      {
        // At once, so that the map and the page change places between two pictures.
        onLanded: (next) => {
          const visit = ++visits.current;
          if (next) {
            flushSync(() => {
              setSource(sources.now(next.field.file));
              setLanded({ ...next, visit });
            });
            const { path } = next.field.parcel;
            const known = readAddress(location.hash).file === path;
            goTo({ file: path, line: next.line + 1 }, !known);
            return;
          }
          page.current?.fade();
          setTimeout(() => visits.current === visit && setLanded(null), 240);
          ground.current?.focus({ preventScroll: true });
        },
        // Free moves only show in the address once the map stands still.
        onStill: () => {
          const path = made.mover.isHome() ? [] : made.mover.inView();
          goTo({ folder: path.filter((p) => p.file === null).at(-1)?.path ?? "" }, false);
        },
        onOpen: (open) => page.current?.open(open),
        onRead: (pixels) => page.current?.read(pixels),
      },
    );
    engine.current = made;
    /** Goes where the address says. */
    const follow = (atOnce: boolean) => {
      const { file, line, folder } = readAddress(location.hash);
      const field = made.layout.fields.find((f) => f.parcel.path === file);
      if (field) {
        if (made.mover.landed) page.current?.leave({ by: "key" });
        made.mover.open(field.parcel, line - 1, atOnce);
      } else {
        const to = made.layout.folders.find((f) => f.parcel.path === folder)?.parcel ?? null;
        if (made.mover.landed) page.current?.leave({ by: "path", to });
        else if (to) made.mover.flyTo(to);
        else if (!atOnce) made.mover.flyHome();
      }
      made.wake();
    };
    if (location.hash) follow(true);
    const back = () => follow(false);
    window.addEventListener("popstate", back);
    window.__kenmapLand = made;
    return () => {
      window.removeEventListener("popstate", back);
      engine.current = null;
      made.dispose();
    };
  }, [files, sources]);
  useEffect(() => {
    let here = true;
    if (landed)
      sources.get(landed.field.file).then((next) => {
        if (here) setSource(next);
      });
    return () => {
      here = false;
    };
  }, [landed, sources]);
  useEffect(() => {
    // Without any facts the land stays bare. The sentence says why.
    if (!reading && facts.source !== "none") engine.current?.setFacts(facts, land);
  }, [facts, land, reading]);

  const withoutHistory = manifest.options.history === "none";
  const words = useMemo(
    () => sentence(facts, { reading, failed, stopped, withoutHistory }),
    [facts, reading, failed, stopped, withoutHistory],
  );
  const { path, depth, still } = outlook;
  const moved = useCallback((top: number) => engine.current?.pageMoved(top), []);
  const ready = useCallback(() => engine.current?.pageReady(), []);
  const go = (act: (e: Engine) => void, to: Parcel | null) => {
    if (!engine.current) return;
    if (engine.current.mover.landed && page.current) return page.current.leave({ by: "path", to });
    act(engine.current);
    engine.current.wake();
    ground.current?.focus({ preventScroll: true });
  };

  // The frame around what has the focus is for those who use the keys.
  const [keys, setKeys] = useState(false);

  return (
    <main
      className="land"
      data-depth={depth}
      data-page={landed ? "" : undefined}
      data-keys={keys ? "" : undefined}
      onKeyDownCapture={() => setKeys(true)}
      onPointerDownCapture={() => setKeys(false)}
    >
      {/* biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: the map takes keys of its own. */}
      <canvas
        className="land-ground"
        ref={ground}
        tabIndex={0}
        role="application"
        aria-label={`Map of ${manifest.repo.name}. Enter or plus goes down, Escape goes back up, the arrow keys move.`}
      />
      {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: without a tabindex nothing can focus it. */}
      <canvas className="land-names" ref={paper} aria-hidden="true" />
      {landed && engine.current && (
        <Page
          key={landed.visit}
          ref={page}
          path={landed.field.parcel.path}
          landed={landed}
          source={source}
          land={land}
          language={engine.current.languageOf(landed.field.file)}
          stage={engine.current.mover.stage}
          onReady={ready}
          onMoved={moved}
          onWheel={(e) => engine.current?.turn(e)}
          onLeave={(line, top, how) => engine.current?.leavePage(line, top, how)}
          onLine={(line) => goTo({ file: landed.field.parcel.path, line: line + 1 }, false)}
        />
      )}
      <div className="land-shade top" />
      <div className="land-shade foot" />
      <header>
        <h1 data-words>{manifest.repo.name}</h1>
        <p data-words role="status" aria-label={spoken(words)}>
          {words.before}
          <b>{words.number}</b>
          {words.after}
        </p>
        {depth > 0 && (
          <nav data-words aria-label="Where you are">
            <button type="button" onClick={() => go((e) => e.mover.flyHome(), null)}>
              {manifest.repo.name}
            </button>
            {path.map((parcel) => (
              <span key={parcel.path}>
                <i aria-hidden="true">/</i>
                <button type="button" onClick={() => go((e) => e.mover.flyTo(parcel), parcel)}>
                  {parcel.name}
                </button>
              </span>
            ))}
            <Details parcel={path.at(-1)} facts={reading ? null : facts} />
          </nav>
        )}
      </header>
      <div className="land-corner" data-words>
        <button type="button" onClick={() => setInfo(true)} aria-label="How to read this map">
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="10" cy="10" r="8.2" />
            <path d="M10 9.2v5M10 6v.2" />
          </svg>
        </button>
        <span className="land-mark">
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3 6.2q3.5-3 7 0t7 0M3 10.4q3.5-3 7 0t7 0M3 14.6q3.5-3 7 0t7 0" />
          </svg>
          Kenmap
        </span>
      </div>
      <footer>
        <Legend facts={facts} reading={reading} />
        <p className="land-hint" data-words>
          {still ? (
            <>
              A still picture. The moving map
              <br />
              needs WebGL2, which is off here.
            </>
          ) : facts.total.every((lines) => lines === 0) ? null : landed ? (
            <>
              Scroll to the first line
              <br />
              or press Esc to go up
            </>
          ) : depth === 0 ? (
            <>
              Scroll or click
              <br />
              to go down
            </>
          ) : (
            <>
              Scroll back or press Esc
              <br />
              to come up
            </>
          )}
        </p>
      </footer>
      {info && (
        <LandInfo
          manifest={manifest}
          facts={facts}
          bare={!reading && facts.source === "none"}
          capped={engine.current?.capped() ?? []}
          onClose={() => setInfo(false)}
        />
      )}
    </main>
  );
}

/** Numbers for the folder or file in view, and a word if its area isn't its length. */
function Details({ parcel, facts }: { parcel: Parcel | undefined; facts: GroundFacts | null }) {
  if (!parcel) return null;
  const tally = facts && facts.source !== "none" ? tallyOf(parcel, facts) : null;
  return (
    <small>
      {details(parcel.lines, tally, facts?.source === "counts")}
      {parcel.capped && " · drawn smaller than its length, so that it leaves room for the rest"}
    </small>
  );
}

function tallyOf(parcel: Parcel, facts: GroundFacts): Tally {
  if (parcel.file !== null) return facts.files[parcel.file] ?? [0, 0, 0];
  const sum: Tally = [0, 0, 0];
  for (const kid of parcel.kids) {
    const [clear, haze, fog] = tallyOf(kid, facts);
    sum[0] += clear;
    sum[1] += haze;
    sum[2] += fog;
  }
  return sum;
}
