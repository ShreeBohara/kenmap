import type { Files, Manifest } from "../bundle/data";
import { readSource, type Source } from "../source";

/** The code of the files, fetched once each when somebody comes close. */
export class Sources {
  private readonly known = new Map<number, Promise<Source>>();
  private readonly there = new Map<number, Source>();

  constructor(
    private readonly bundleUrl: URL,
    private readonly files: Files,
    private readonly manifest: Manifest,
  ) {}

  /** False for a map that was exported without the code. */
  get offered(): boolean {
    return this.manifest.options.source === true;
  }
  /** What has arrived already. */
  now(file: number): Source | undefined {
    return this.there.get(file);
  }
  /** Never fails: if the code can't be had, the answer holds the reason in words. */
  get(file: number): Promise<Source> {
    let source = this.known.get(file);
    if (!source) {
      source = this.fetch(file).catch((error: unknown) => {
        this.known.delete(file); // The next visit may try again.
        return { reason: error instanceof Error ? error.message : String(error) };
      });
      this.known.set(file, source);
    }
    return source;
  }
  private async fetch(file: number): Promise<Source> {
    if (!this.offered) return { reason: "This map was exported without the code." };
    const url = new URL(`source/${file}.json`, this.bundleUrl);
    const response = await fetch(url, { redirect: "error" });
    if (!response.ok) throw Error("The server could not load this file.");
    const source = readSource(await response.json(), {
      head: this.manifest.repo.head.sha,
      id: file,
      count: this.files.lines[file] ?? 0,
      history: this.manifest.options.history === "all",
    });
    this.there.set(file, source);
    return source;
  }
}
