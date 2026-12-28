/**
 * What the address says about the place on the map. The names are the ones of the old map, so that
 * its links open the same place here. Anything else in the address stays as it is.
 */
export interface Address {
  folder: string;
  file: string;
  /** Counted from 1, like people do. */
  line: number;
}

export function readAddress(hash: string): Address {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const line = Number(p.get("line"));
  return {
    folder: p.get("folder") ?? "",
    file: p.get("file") ?? "",
    line: Number.isSafeInteger(line) && line > 0 ? line : 1,
  };
}

export function withAddress(hash: string, { folder, file, line }: Partial<Address>): string {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  for (const name of ["folder", "file", "line"]) p.delete(name);
  if (folder) p.set("folder", folder);
  if (file) p.set("file", file);
  if (file && line && line > 1) p.set("line", String(line));
  return p.size ? `#${p}` : "";
}

/** `step`: the Back button returns to where it was before. */
export function goTo(address: Partial<Address>, step: boolean) {
  const hash = withAddress(location.hash, address);
  if (hash === location.hash) return;
  const url = location.pathname + location.search + hash;
  history[step ? "pushState" : "replaceState"](null, "", url);
}
