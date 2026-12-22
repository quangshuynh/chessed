/** Shows a partial calendar date such as `2026-09` no more exactly than known. */
export function formatDay(
  value: string | null | undefined,
  locale?: string,
): string | null {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value ?? "");
  if (!match) return null;
  const [, year, month, day] = match;
  const date = new Date(
    Date.UTC(Number(year), Number(month ?? 1) - 1, Number(day ?? 1)),
  );
  // Rejects dates such as 2026-13-40, which would silently roll over.
  if (month && date.getUTCMonth() !== Number(month) - 1) return null;
  if (!month) return year;
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    ...(day
      ? { dateStyle: "medium" as const }
      : { year: "numeric" as const, month: "long" as const }),
  }).format(date);
}

/** A moment in the reader's own time zone, as a day. */
export function formatTimestampDay(value: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
    new Date(value),
  );
}

export function plural(
  count: number,
  singular: string,
  many = `${singular}s`,
): string {
  return `${count} ${count === 1 ? singular : many}`;
}

export function formatBytes(bytes: number): string {
  const kilobytes = bytes / 1024;
  if (kilobytes < 1000) return `${Math.ceil(kilobytes)} KB`;
  const megabytes = kilobytes / 1024;
  return `${megabytes < 10 ? Number(megabytes.toFixed(1)) : Math.round(megabytes)} MB`;
}
