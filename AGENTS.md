# Chessed agent guidance

## Project identity

Chessed is an independent open-source chess game analyzer that turns imported games into explainable, reproducible reviews. It is not affiliated with Chess.com.

## Architecture

Preserve these boundaries:

- `src/lib/sources`: public game-source adapters; never scrape Chess.com or request Chess.com passwords.
- `src/lib/chess`: PGN parsing, legal moves, and reconstructed positions. Use chess.js for legality; do not reimplement chess rules. Preserve custom-FEN games.
- `src/lib/analysis`: Stockfish worker/UCI adapter and whole-game engine orchestration. Raw UCI stays here.
- `src/lib/review/interfaces.ts`: normalized, engine-independent analysis contracts.
- `src/lib/review`: pure Chessed review/scoring domain, independent of React, raw UCI, and game sources.
- `src/lib/training`: which mistakes are practiced and which answers count; pure, and independent of React and raw UCI.
- `src/lib/library`: saved games, reviews, and practice. `game-library.ts` is the only reader and writer of saved data.
- `src/lib/settings`: the reader's preferences.
- `src/components` and `src/app`: presentation; domain policy does not belong in UI components.

Canonical engine evaluations are White-relative: positive favors White and negative favors Black. Mate scores remain first-class mate values; never silently convert mate to fake centipawns. Centralize perspective conversion rather than scattering sign inversions.

## Engineering invariants

- Chessed uses its own documented methodology. Do not invent undocumented scoring behavior merely to imitate Chess.com.
- Keep engine observations distinct from later classifications, accuracy, and explanations.
- Save observations only, and derive the rest again on load. Evidence from another engine, search plan, or review methodology is never shown as current (`docs/analysis-cache.md`).
- Game ids and content keys are a persistence contract: do not change how they are computed, and never edit a released storage migration.
- Avoid unnecessary infrastructure and dependencies.
- Tests should try to falsify domain behavior, including perspective, mate, terminal, malformed-input, and custom-FEN cases—not exist only for coverage.
- Browser tests (`npm run test:e2e`) run against the last production build, so build first. See `docs/development.md`.
- Never include secrets or credentials.
- Do not automatically commit, push, merge, tag, release, or deploy unless explicitly requested.

## Validation

Run `npm run format`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`, `npm audit`, and `git diff --check` for a full change. Keep local `context.md` untracked.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
