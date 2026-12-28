import { originAt, type Source } from "../source";
import type { Land } from "./data";
import { FOG, type Ground, groundOf, HAZE } from "./ground";

/** Lines in a row that come from the same commit, as far as this map knows. Lines count from 0. */
export interface Run {
  from: number;
  /** The line after the last one. */
  to: number;
  ground: Ground;
  /** The start of the commit's day, in seconds since 1970. 0: not known. */
  at: number;
  /** 0 no mark, 1 bot, 2 agent-attributed, 3 unknown. */
  class: number;
}

/** The ground of every line of a file. Without `land.json` the source still knows the marks. */
export function runsOf(land: Land | null, file: number, source: Source | undefined): Run[] {
  const runs: Run[] = [];
  const spans = land?.files[file]?.spans;
  if (land && spans) {
    let from = 0;
    for (let k = 0; k < spans.length; k += 2) {
      const commit = spans[k + 1] ?? 0;
      const to = from + (spans[k] ?? 0);
      const at = land.commits.at[commit] ?? 0;
      const kind = land.commits.class[commit] ?? 3;
      runs.push({ from, to, ground: groundOf(kind, at, land.before), at, class: kind });
      from = to;
    }
  } else if (source && "ranges" in source) {
    for (const r of source.ranges) {
      const agent = r.class === "agent-attributed";
      const kind = agent ? 2 : r.class === "bot" ? 1 : r.class === "unknown" ? 3 : 0;
      runs.push({ from: r.first - 1, to: r.last, ground: agent ? FOG : HAZE, at: 0, class: kind });
    }
  }
  return runs;
}

/** The run a line is in. */
export function runAt(runs: readonly Run[], line: number): Run | undefined {
  let [low, high] = [0, runs.length];
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((runs[middle]?.to ?? 0) <= line) low = middle + 1;
    else high = middle;
  }
  return runs[low];
}

const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

/** What is known about a line, in words. Never who wrote it. */
export function lineWords(run: Run, source: Source | undefined, line: number) {
  const date = run.at > 0 ? day.format(run.at * 1000) : "";
  const commit = source && "ranges" in source ? originAt(source.ranges, line + 1)?.commit : "";
  const what =
    run.class === 3
      ? "From before the history that this copy holds"
      : run.ground === FOG
        ? "From a commit marked by an AI agent"
        : run.class === 1
          ? "From a commit marked by a bot"
          : run.ground === HAZE
            ? "No agent mark on its commit. Nobody can tell"
            : "Last changed before GitHub Copilot came out";
  return { what, date, commit: commit?.slice(0, 7) ?? "" };
}
