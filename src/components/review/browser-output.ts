export interface ReportFile {
  filename: string;
  content: string;
}

export async function writeToClipboard(text: string): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
    throw new Error("Clipboard unavailable");
  }
  await navigator.clipboard.writeText(text);
}

/** Saves an in-memory file through the browser; nothing leaves the device. */
export function downloadReportFile({ filename, content }: ReportFile): void {
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/markdown;charset=utf-8" }),
  );
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
  } finally {
    // Revoke after the click has handed the blob to the download manager.
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
