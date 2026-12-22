/** One or more tag pairs, such as `[White "Alice"]`, opening a line. */
const LEADING_TAGS = /^\s*(?:\[\s*\w+\s+"(?:[^"\\]|\\.)*"\s*\]\s*)+/;

/**
 * Tells whether a brace comment is still open at the end of a line of moves.
 * Braces do not nest, and a semicolon outside them hides the rest of the line.
 */
function endsInComment(line: string, inComment: boolean): boolean {
  let open = inComment;
  for (const character of line) {
    if (open) open = character !== "}";
    else if (character === "{") open = true;
    else if (character === ";") return false;
  }
  return open;
}

/**
 * Splits a file or paste into its games without judging any of them, so one
 * broken game does not cost the others. A game starts wherever tags follow
 * moves; the text of each game is returned untouched.
 */
export function splitPgn(text: string): string[] {
  const starts = [0];
  let hasMoves = false;
  let inComment = false;
  let offset = 0;
  for (const line of text.split("\n")) {
    const tags = inComment ? null : LEADING_TAGS.exec(line);
    if (tags && hasMoves) {
      starts.push(offset);
      hasMoves = false;
    }
    const moves = tags ? line.slice(tags[0].length) : line;
    if (moves.trim()) {
      hasMoves = true;
      inComment = endsInComment(moves, inComment);
    }
    offset += line.length + 1;
  }
  return starts
    .map((start, index) => text.slice(start, starts[index + 1]).trim())
    .filter((game) => game !== "");
}

/** PGN predates Unicode, and many files still use its original encoding. */
export function decodePgnFile(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
