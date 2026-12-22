import type { EngineEvaluation } from "./interfaces";

/** White-relative, in pawns or as the moves until mate: `+0.35`, `-M3`. */
export function formatEvaluation(evaluation: EngineEvaluation): string {
  if (evaluation.kind === "mate") {
    return evaluation.moves < 0
      ? `-M${Math.abs(evaluation.moves)}`
      : `M${evaluation.moves}`;
  }
  if (evaluation.value === 0) return "0.00";
  const pawns = evaluation.value / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
}
