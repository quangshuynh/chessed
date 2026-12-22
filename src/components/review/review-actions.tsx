import { useState } from "react";

import type { ParsedReviewGame } from "@/lib/chess/types";
import type { WholeGameReview } from "@/lib/review/game-review";
import {
  renderReviewReport,
  reviewReportFilename,
} from "@/lib/review/markdown-report";

import type { ReportFile } from "./browser-output";
import styles from "./review-actions.module.css";

interface ExportResult {
  review: WholeGameReview;
  /** Null when the file could not be handed to the browser. */
  filename: string | null;
}

/** What can be done with a finished review as a whole. */
export function ReviewActions({
  review,
  headers,
  onAnalyze,
  onDownload,
}: {
  review: WholeGameReview;
  headers: ParsedReviewGame["headers"];
  onAnalyze: () => void;
  onDownload: (file: ReportFile) => void;
}) {
  const [exported, setExported] = useState<ExportResult | null>(null);
  // A message about an earlier review says nothing about this one.
  const result = exported?.review === review ? exported : null;

  /** Renders the completed review only; export never starts engine work. */
  function exportReport() {
    try {
      const filename = reviewReportFilename(review);
      onDownload({
        filename,
        content: renderReviewReport({ review, headers }),
      });
      setExported({ review, filename });
    } catch {
      setExported({ review, filename: null });
    }
  }

  return (
    <>
      <div className={styles.actions}>
        <button
          type="button"
          className="button button-small"
          onClick={exportReport}
        >
          Export report (Markdown)
        </button>
        <button
          type="button"
          className="button button-small"
          onClick={onAnalyze}
        >
          Analyze Again
        </button>
      </div>
      <div role="status" className={styles.result}>
        {result?.filename && <p>Report saved as {result.filename}.</p>}
      </div>
      {result?.filename === null && (
        <p className="notice" data-tone="error" role="alert">
          The report could not be exported. The review is unchanged; try again.
        </p>
      )}
    </>
  );
}
