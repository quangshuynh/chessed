/**
 * Paul Morphy against Duke Karl and Count Isouard, Paris 1858, before
 * 16. Qb8+ Nxb8 17. Rd8#. No other first move forces checkmate in two, which
 * the tests prove by trying them all.
 */
export const EXAMPLE_GAME = {
  white: { name: "Paul Morphy", rating: null },
  black: { name: "Duke Karl / Count Isouard", rating: null },
  fen: "4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 16",
  lastMove: { from: "f6", to: "d7" },
  /** White's moves are for the visitor to find; Black's play themselves. */
  solution: ["b3b8", "d7b8", "d1d8"],
};
