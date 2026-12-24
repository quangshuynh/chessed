# Browser confirmation and lifecycle soak

This validation uses the production Stockfish 18 lite worker. Run the bounded
opt-in suite with `npm run build && npm run test:e2e:soak`. It is opt-in so the
82-position game, repeated runs, garbage collection, and CPU-throttled browser
work do not slow ordinary CI.

## Fixtures and observations

- A custom-FEN Légal position exercises one depth-16 confirmation. Visible
  progress changed from three base/enrichment steps to four total steps.
- Fischer–Spassky, Reykjavik 1972 game 6 supplies 82 reconstructed positions,
  well beyond the previous 31-position fixture. The measured run performed 54
  selective enrichments and one confirmation: totals changed 83 -> 137 -> 138.
- The same browser session completes a confirmed review, starts again, cancels,
  starts a third time, completes, navigates results, analyzes the longer game,
  changes board selection repeatedly, and finally navigates away.
- Chromium exposed exactly one Stockfish worker while each run was active and
  zero after completion, cancellation, and navigation. Unit tests separately
  force several and consecutive confirmations, including adjacent White and
  Black plies, because tuning a real position to a shallow numeric band would
  be a brittle test fixture.

On 2026-12-24, on Windows 11 with headless Chromium (AMD Ryzen 9 9950X3D) under a
390x844 viewport and 4x CPU throttling, two runs took 0.92 and 0.95 s for the
confirmed one-move review, and 8.65 and 8.72 s for the 82 positions. Measured
inside the page, cancelling showed after 84 to 131 ms, with the worker gone after
137 to 224 ms. Two days earlier, on an Intel Core i7-9700, the two reviews had
taken 2.0 and 11.1 s. These are local observations, not budgets or
physical-mobile measurements. Navigation remained responsive, the main layout and
long PV stayed contained, progress advanced, and no main-thread freeze was
observed.

CDP heap usage after explicit garbage collection was 6.76 MB at baseline, 8.14 MB
after repeated completion/cancellation, 8.72 MB after the long run, and 5.05 MB
after leaving the page. The second run gave 6.74, 8.15, 8.68, and 6.26 MB. This
small sample detects no obvious retained-run growth, but it is not a proof that
the application is leak-free and does not justify production memory
instrumentation.

## Physical phone/tablet checklist

No physical device was available for this interval. On a real phone or tablet:

1. Use a current Safari or Chrome release and open the Fischer–Spassky soak PGN.
2. Tap **Analyze Game** and confirm progress continues while the board's
   Previous/Next controls remain responsive.
3. Cancel once during later progress, verify that no partial review appears,
   then retry and complete. Analyze again and cancel: the finished review must
   come back.
4. Select opening, middle, and final moves; verify the board, labels, and long
   principal variation fit without horizontal page overflow.
5. Analyze again, navigate away during the run, and return: the saved review must
   appear without another run.
6. Practice a mistake by tapping and by dragging, and turn the phone on its side.
7. Close the browser completely, open the library, and verify that the review is
   there without another run.

Worker termination, stale promises, and heap retention cannot be observed
reliably from the device UI; retain the automated lifecycle suite for those
checks. Record the actual device, OS, browser, thermal state, and timings before
describing any result as physical-mobile validation.
