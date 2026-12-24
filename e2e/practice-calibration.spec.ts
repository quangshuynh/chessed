import { test } from "@playwright/test";
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";

import { Chess } from "chess.js";

import { reviewGame } from "../src/lib/analysis/review-game";
import {
  StockfishAnalyzer,
  type UciWorker,
} from "../src/lib/analysis/stockfish";
import { parsePgnToReviewGame } from "../src/lib/chess/pgn";
import type { ErrorLabel } from "../src/lib/review/shown-label";
import {
  bestLine,
  costOf,
  engineLine,
  isGoodEnough,
  isWorthFinding,
  type JudgedLine,
} from "../src/lib/training/judged-line";
import {
  TRAINING_METHODOLOGY_VERSION,
  TRAINING_POLICY,
} from "../src/lib/training/policy";
import { createPracticeEngine } from "../src/lib/training/practice-engine";
import {
  selectPracticePositions,
  type PracticePosition,
} from "../src/lib/training/practice-positions";

test.skip(
  !process.env.CHESSED_PRACTICE_CALIBRATION,
  "Run explicitly with npm run test:practice-calibration",
);

/** Rated games from four rating bands, drawn earlier and for another purpose. */
const SAMPLE = "calibration/results/performance-v2/selected-games.json";
const RESULTS = "calibration/results/practice-policy.json";
const ENGINE = resolve("public/stockfish/stockfish-18-lite-single.js");
const ENGINES = Number(
  process.env.CHESSED_CALIBRATION_ENGINES ??
    Math.max(1, Math.floor(availableParallelism() / 2)),
);
/** The second opinion: the same engine, given many times longer. */
const REFERENCE_DEPTH = 20;
/** One exercise in this many is answered with every legal move. */
const EVERY_ANSWER_TO = 4;

interface Exercise {
  game: string;
  position: PracticePosition;
  earlierPositions: readonly string[];
}

/** The engine file that the browser runs, in a process of its own. */
function startEngine(): UciWorker {
  const engine = spawn(process.execPath, [ENGINE], {
    stdio: ["pipe", "pipe", "ignore"],
  });
  const worker = Object.assign(new EventTarget(), {
    postMessage: (message: string) => void engine.stdin.write(`${message}\n`),
    terminate: () => void engine.kill(),
  });
  createInterface({ input: engine.stdout }).on("line", (data) =>
    worker.dispatchEvent(new MessageEvent("message", { data })),
  );
  return worker as UciWorker;
}

const analyzerFactory = () =>
  new StockfishAnalyzer({ createWorker: startEngine, timeoutMs: 600_000 });

/**
 * Works through a list with several engines at once, keeping its order. Every
 * item gets a new engine, so no result depends on what ran before it.
 */
async function withEngines<Item, Result>(
  items: readonly Item[],
  work: (item: Item, analyzer: StockfishAnalyzer) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = [];
  const queue = items.entries();
  await Promise.all(
    Array.from({ length: ENGINES }, async () => {
      for (const [index, item] of queue) {
        const analyzer = analyzerFactory();
        try {
          results[index] = await work(item, analyzer);
        } finally {
          analyzer.dispose();
        }
      }
    }),
  );
  return results;
}

/** The first games of every rating band, and every exercise in them. */
async function takeExercises(
  gamesPerBand: number,
): Promise<{ games: string[]; exercises: Exercise[] }> {
  const sample = JSON.parse(await readFile(SAMPLE, "utf8")) as {
    games: { id: string; band: string; partition: string; pgn: string }[];
  };
  const taken = new Map<string, number>();
  const games = sample.games.filter(({ band, partition }) => {
    if (partition !== "train") return false;
    taken.set(band, (taken.get(band) ?? 0) + 1);
    return taken.get(band)! <= gamesPerBand;
  });
  const exercises = await withEngines(games, async ({ id, pgn }, analyzer) => {
    const game = parsePgnToReviewGame(pgn);
    const review = await reviewGame({ game, analyzer });
    return (["white", "black"] as const).flatMap((side) =>
      selectPracticePositions(review, side, { includeInaccuracies: true }).map(
        (position): Exercise => ({
          game: id,
          position,
          earlierPositions: game.positions.slice(0, position.move.ply),
        }),
      ),
    );
  });
  return { games: games.map(({ id }) => id), exercises: exercises.flat() };
}

const legalMoves = (fen: string) =>
  new Chess(fen).moves({ verbose: true }).map(({ lan }) => lan);

/** Holds up to three moves of one position against each other. */
async function compareDeeply(
  analyzer: StockfishAnalyzer,
  fen: string,
  moves: readonly string[],
): Promise<(uci: string) => JudgedLine> {
  const searchMoves = [...new Set(moves)];
  const { candidates = [], limit } = await analyzer.analyzePosition({
    fen,
    limit: { kind: "depth", value: REFERENCE_DEPTH },
    candidateCount: searchMoves.length,
    searchMoves,
    independent: true,
  });
  const lines = candidates.map((candidate) =>
    engineLine(candidate, limit.achievedDepth),
  );
  return (uci) => {
    const line = lines.find(({ moveUci }) => moveUci === uci);
    if (!line) throw new Error(`The search left out ${uci}.`);
    return line;
  };
}

const count = <Item>(items: readonly Item[], test: (item: Item) => boolean) =>
  items.filter(test).length;

const rounded = (value: number | null) =>
  value === null ? null : Number(value.toFixed(3));

test("the practice rules on real games", async () => {
  test.setTimeout(7_200_000);
  const { exercises, games } = await takeExercises(12);

  // What practice does with each exercise, and what a deep search says of it.
  const looks = await withEngines(exercises, async ({ position }, analyzer) => {
    const { fenBefore, player, uci } = position.move;
    const practice = createPracticeEngine({ analyzerFactory: () => analyzer });
    const withdrawn = (await practice.reconsider(position)) !== null;
    const free = await analyzer.analyzePosition({
      fen: fenBefore,
      limit: { kind: "depth", value: REFERENCE_DEPTH },
      candidateCount: 1,
      independent: true,
    });
    const solution = bestLine(position.move).moveUci;
    const first = free.principalVariationUci[0];
    const line = await compareDeeply(analyzer, fenBefore, [
      first,
      solution,
      uci,
    ]);
    const strongest = [line(first), line(solution)].reduce((left, right) =>
      costOf(left, right, player) ? right : left,
    );
    return {
      withdrawn,
      strongest: strongest.moveUci,
      worthFinding: isWorthFinding(strongest, line(uci), player),
      solutionHolds: isGoodEnough(line(solution), strongest, player),
      solutionCost: costOf(line(solution), strongest, player),
    };
  });

  const answers = exercises
    .map((exercise, index) => ({ exercise, look: looks[index] }))
    .filter(
      ({ exercise, look }) =>
        exercise.position.kind !== "inaccuracy" && !look.withdrawn,
    )
    .filter((_, index) => index % EVERY_ANSWER_TO === 0)
    .flatMap(({ exercise, look }) => {
      const { move } = exercise.position;
      return legalMoves(move.fenBefore)
        .filter((uci) => uci !== move.uci && uci !== bestLine(move).moveUci)
        .map((uci) => ({ exercise, uci, strongest: look.strongest }));
    });
  const judged = await withEngines(
    answers,
    async ({ exercise, strongest, uci }, analyzer) => {
      const { earlierPositions, position } = exercise;
      const { fenBefore, player } = position.move;
      const { basis, cost, verdict } = await createPracticeEngine({
        analyzerFactory: () => analyzer,
      }).judge({ position, attemptUci: uci, earlierPositions });
      const answer = { exercise, uci, basis, cost, verdict };
      if (basis === "rules") return { ...answer, deeper: null };
      const line = await compareDeeply(analyzer, fenBefore, [strongest, uci]);
      return {
        ...answer,
        deeper: {
          accepted: isGoodEnough(line(uci), line(strongest), player),
          cost: costOf(line(uci), line(strongest), player),
        },
      };
    },
  );

  const summary = (kinds: readonly ErrorLabel[]) => {
    const own = looks.filter((_, index) =>
      kinds.includes(exercises[index].position.kind),
    );
    const kept = own.filter(({ withdrawn }) => !withdrawn);
    return {
      selected: own.length,
      nothingToFind: count(own, ({ worthFinding }) => !worthFinding),
      solutionTooWeak: count(own, ({ solutionHolds }) => !solutionHolds),
      withdrawn: own.length - kept.length,
      withdrawnThoughSound: count(
        own,
        (look) => look.withdrawn && look.worthFinding && look.solutionHolds,
      ),
      stillNothingToFind: count(kept, ({ worthFinding }) => !worthFinding),
      stillSolutionTooWeak: count(kept, ({ solutionHolds }) => !solutionHolds),
    };
  };
  const accepted = judged.filter(({ verdict }) => verdict === "solved");
  const refused = judged.filter(
    ({ verdict }) => verdict === "improved" || verdict === "rejected",
  );
  const withdrawn = judged.filter(({ verdict }) => verdict === "disputed");
  // How many moves besides the solution are accepted where the exercise stands.
  const others = [...Map.groupBy(judged, ({ exercise }) => exercise).values()]
    .filter((own) => !own.some((answer) => withdrawn.includes(answer)))
    .map((own) => count(own, ({ verdict }) => verdict === "solved"));
  const result = {
    methodology: TRAINING_METHODOLOGY_VERSION,
    policy: TRAINING_POLICY,
    sample: SAMPLE,
    games,
    referenceDepth: REFERENCE_DEPTH,
    exercises: {
      all: summary(["blunder", "mistake", "miss"]),
      blunders: summary(["blunder"]),
      mistakes: summary(["mistake"]),
      misses: summary(["miss"]),
      inaccuracies: summary(["inaccuracy"]),
    },
    answers: {
      exercises: new Set(answers.map(({ exercise }) => exercise)).size,
      judged: judged.length,
      settledWithoutCheck: count(judged, ({ basis }) => basis !== "check"),
      accepted: accepted.length,
      acceptedButNotDeeper: count(
        accepted,
        ({ deeper }) => deeper?.accepted === false,
      ),
      highestDeeperCostAccepted: rounded(
        Math.max(...accepted.map(({ deeper }) => deeper?.cost ?? 0)),
      ),
      refused: refused.length,
      refusedButNotDeeper: count(
        refused,
        ({ deeper }) => deeper?.accepted === true,
      ),
      withdrawnWithTheExercise: withdrawn.length,
      exercisesWithdrawn: new Set(withdrawn.map(({ exercise }) => exercise))
        .size,
      leftOpen: count(judged, ({ verdict }) => verdict === "inconclusive"),
    },
    otherAcceptedMoves: {
      none: count(others, (moves) => moves === 0),
      oneOrTwo: count(others, (moves) => moves === 1 || moves === 2),
      more: count(others, (moves) => moves > 2),
    },
    doubtfulExercises: exercises.flatMap(({ game, position }, index) => {
      const {
        solutionCost,
        solutionHolds,
        strongest,
        withdrawn,
        worthFinding,
      } = looks[index];
      return worthFinding && solutionHolds && !withdrawn
        ? []
        : [
            {
              game,
              ply: position.move.ply,
              kind: position.kind,
              played: position.move.uci,
              solution: bestLine(position.move).moveUci,
              strongest,
              withdrawn,
              worthFinding,
              solutionCost: rounded(solutionCost),
            },
          ];
    }),
    doubtfulAnswers: judged
      .filter(
        ({ deeper, verdict }) =>
          verdict === "disputed" ||
          verdict === "inconclusive" ||
          (deeper && deeper.accepted !== (verdict === "solved")),
      )
      .map(({ basis, cost, deeper, exercise, uci, verdict }) => ({
        game: exercise.game,
        ply: exercise.position.move.ply,
        answer: uci,
        basis,
        verdict,
        cost: rounded(cost),
        deeperCost: rounded(deeper?.cost ?? null),
      })),
  };
  await writeFile(RESULTS, `${JSON.stringify(result, null, 2)}\n`);

  const { doubtfulAnswers, doubtfulExercises, ...figures } = result;
  console.log(
    JSON.stringify(figures, null, 2),
    `\n${doubtfulExercises.length} doubtful exercises, ${doubtfulAnswers.length} doubtful answers`,
  );
});

test("how long a player waits for a check", async () => {
  test.setTimeout(600_000);
  const { exercises } = await takeExercises(3);
  // One at a time, by an engine that is already running.
  const practice = createPracticeEngine({ analyzerFactory });
  await practice.evaluate(new Chess().fen());
  const times: number[] = [];
  for (const { earlierPositions, position } of exercises) {
    if (position.kind === "inaccuracy") continue;
    for (const attemptUci of legalMoves(position.move.fenBefore)) {
      const started = performance.now();
      const { basis } = await practice.judge({
        position,
        attemptUci,
        earlierPositions,
      });
      if (basis !== "check") continue;
      times.push(performance.now() - started);
      break;
    }
  }
  practice.dispose();
  times.sort((left, right) => left - right);
  const [median, most, slowest] = [0.5, 0.95, 1].map((share) =>
    Math.round(times[Math.floor(share * (times.length - 1))]),
  );
  console.log(
    `${times.length} checks: median ${median} ms, 95% within ${most} ms, slowest ${slowest} ms`,
  );
});
