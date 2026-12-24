export type MoveSound = "move" | "capture" | "check" | "checkmate";

/** Standard notation already says everything a sound depends on. */
export function getMoveSound({ san }: { san: string }): MoveSound {
  if (san.endsWith("#")) return "checkmate";
  if (san.endsWith("+")) return "check";
  return san.includes("x") ? "capture" : "move";
}
