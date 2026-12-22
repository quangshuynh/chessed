/** One or more tag pairs, such as `[White "Alice"]`, opening a line. */
const LEADING_TAGS = /^\s*(?:\[\s*\w+\s+"(?:[^"\\]|\\.)*"\s*\]\s*)+/;

/** Every game ends in one of these, with or without tags before it. */
const FINAL_RESULT = /(?:^|\s)(?:1-0|0-1|1\/2-1\/2|\*)\s*$/;
const LEADING_MOVE_NUMBER = /^\s*\d+\s*\./;

/**
 * Takes the comments out of a line of moves. Braces do not nest and may span
 * lines, and a semicolon outside them hides the rest of the line.
 */
function withoutComments(
  line: string,
  inComment: boolean,
): { moves: string; inComment: boolean } {
  let moves = "";
  let open = inComment;
  for (const character of line) {
    if (open) open = character !== "}";
    else if (character === "{") open = true;
    else if (character === ";") break;
    else moves += character;
  }
  return { moves, inComment: open };
}

/**
 * Splits a file or paste into its games without judging any of them, so one
 * broken game does not cost the others. A game starts wherever tags follow
 * moves, or move numbers follow a result; the text of each game is returned
 * untouched.
 */
export function splitPgn(text: string): string[] {
  const starts = [0];
  let hasMoves = false;
  let finished = false;
  let inComment = false;
  let offset = 0;
  for (const line of text.split("\n")) {
    const tags = inComment ? null : LEADING_TAGS.exec(line);
    const anotherGame = tags
      ? hasMoves
      : finished && !inComment && LEADING_MOVE_NUMBER.test(line);
    if (anotherGame) {
      starts.push(offset);
      hasMoves = false;
      finished = false;
    }
    const rest = tags ? line.slice(tags[0].length) : line;
    if (rest.trim()) {
      hasMoves = true;
      const read = withoutComments(rest, inComment);
      inComment = read.inComment;
      if (read.moves.trim()) finished = FINAL_RESULT.test(read.moves);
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
