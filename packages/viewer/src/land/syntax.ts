/**
 * Finds the parts of code that get a colour of their own: comments, strings and keywords. It reads
 * a file line by line from the top, because a comment or a text can go on over many lines. It is no
 * parser. Where it is wrong, a word has the wrong colour, and never the wrong letters.
 */
export const PLAIN = 0;
export const COMMENT = 1;
export const KEYWORD = 2;
export const TEXT = 3;
export type Kind = typeof PLAIN | typeof COMMENT | typeof KEYWORD | typeof TEXT;

/** A part of a line, from one character up to but not including another. */
export type Part = [from: number, to: number, kind: Kind];

const KEYWORDS = new Set(
  (
    "as async await break case catch class const continue def default defer del do else enum " +
    "except export extends false False finally fn for from func function go if impl import in " +
    "interface let match mod move mut new nil None nonlocal null package pass private pub public " +
    "raise range ref return self Self static struct super switch this throw trait true True try " +
    "type typeof use val var void where while with yield"
  ).split(" "),
);

interface Grammar {
  /** What begins a comment up to the end of the line. */
  line: string;
  /** Pairs that can span lines: what opens them, what closes them, what they are. */
  long: Array<[open: string, close: string, kind: Kind]>;
  quotes: string;
}
const SLASHES: Grammar = { line: "//", long: [["/*", "*/", COMMENT]], quotes: "\"'" };
const HASHES: Grammar = { line: "#", long: [], quotes: "\"'" };
const GRAMMARS: Record<string, Grammar> = {
  JavaScript: { ...SLASHES, long: [...SLASHES.long, ["`", "`", TEXT]] },
  TypeScript: { ...SLASHES, long: [...SLASHES.long, ["`", "`", TEXT]] },
  Go: { ...SLASHES, long: [...SLASHES.long, ["`", "`", TEXT]] },
  Rust: { ...SLASHES, quotes: '"' },
  Python: {
    ...HASHES,
    long: [
      ['"""', '"""', TEXT],
      ["'''", "'''", TEXT],
    ],
  },
};
for (const name of ["Java", "C", "C++", "C#", "Kotlin", "Swift", "Scala", "Dart", "PHP"])
  GRAMMARS[name] = SLASHES;
for (const name of ["Ruby", "Shell", "YAML", "TOML"]) GRAMMARS[name] = HASHES;

/** Longer lines stay plain: they are data, and a pattern could take very long on them. */
const LONGEST = 4000;
const WORD = /[\p{L}_$][\p{L}\p{N}_$]*/uy;

/** Reads the lines of one file in order. Lines that are left out may give later ones the wrong colour. */
export function colours(language: string): (line: string) => Part[] {
  const grammar = GRAMMARS[language];
  if (!grammar) return () => [];
  let open: Grammar["long"][number] | null = null;
  return (line) => {
    const parts: Part[] = [];
    if (line.length > LONGEST) return parts;
    let at = 0;
    const closeFrom = (from: number) => {
      if (!open) return;
      const [, close, kind] = open;
      let end = line.indexOf(close, from);
      while (kind === TEXT && end > 0 && line[end - 1] === "\\" && line[end - 2] !== "\\")
        end = line.indexOf(close, end + 1);
      const to = end < 0 ? line.length : end + close.length;
      if (to > at) parts.push([at, to, kind]);
      if (end >= 0) open = null;
      at = to;
    };
    closeFrom(0);
    while (at < line.length) {
      const letter = line[at] ?? "";
      if (letter === " " || letter === "\t") {
        at++;
        continue;
      }
      // Two slashes after a backslash are the end of a pattern such as /a\//.
      if (line.startsWith(grammar.line, at) && line[at - 1] !== "\\") {
        parts.push([at, line.length, COMMENT]);
        break;
      }
      const long = grammar.long.find(([start]) => line.startsWith(start, at));
      if (long) {
        open = long;
        closeFrom(at + long[0].length);
        continue;
      }
      if (grammar.quotes.includes(letter)) {
        let end = at + 1;
        while (end < line.length && line[end] !== letter) end += line[end] === "\\" ? 2 : 1;
        end = Math.min(line.length, end + 1);
        parts.push([at, end, TEXT]);
        at = end;
        continue;
      }
      WORD.lastIndex = at;
      const word = WORD.exec(line)?.[0];
      if (word) {
        // A property that is called like a keyword is only a name.
        if (KEYWORDS.has(word) && line[at - 1] !== ".") parts.push([at, at + word.length, KEYWORD]);
        at += word.length;
      } else at++;
    }
    return parts;
  };
}
