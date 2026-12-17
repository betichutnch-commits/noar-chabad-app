/**
 * Stable column identity for import rows.
 * Never use header text alone — duplicates / empty headers would collide.
 *
 * Storage key in raw_answers: `c{index}::{header_raw}`
 * Legacy keys (pre-stable-id imports) remain plain header strings and still display.
 */

export const RAW_ANSWER_KEY_SEP = "::";

export type ParsedImportColumn = {
  /** 0-based column index in the sheet. */
  index: number;
  /** Stable id: `c0`, `c1`, … */
  column_id: string;
  /** Exact header cell text (may be empty or duplicated). */
  header_raw: string;
  /** UI label distinguishing duplicates/empties: e.g. "סניף (עמודה 8)". */
  header_display: string;
};

export type DecodedRawAnswerKey = {
  column_id: string | null;
  index: number | null;
  header: string;
  legacy: boolean;
};

export function columnIdForIndex(index: number): string {
  return `c${index}`;
}

export function encodeRawAnswerKey(index: number, headerRaw: string): string {
  return `${columnIdForIndex(index)}${RAW_ANSWER_KEY_SEP}${headerRaw}`;
}

export function decodeRawAnswerKey(key: string): DecodedRawAnswerKey {
  const sep = key.indexOf(RAW_ANSWER_KEY_SEP);
  if (sep > 0) {
    const idPart = key.slice(0, sep);
    const header = key.slice(sep + RAW_ANSWER_KEY_SEP.length);
    const m = /^c(\d+)$/.exec(idPart);
    if (m) {
      return {
        column_id: idPart,
        index: Number(m[1]),
        header,
        legacy: false,
      };
    }
  }
  return { column_id: null, index: null, header: key, legacy: true };
}

/** Build column metadata; duplicate/empty headers get disambiguated display labels. */
export function buildParsedColumns(headerCells: string[]): ParsedImportColumn[] {
  const counts = new Map<string, number>();
  for (const h of headerCells) {
    const key = h; // exact, including trailing spaces
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const seen = new Map<string, number>();

  return headerCells.map((header_raw, index) => {
    const dupTotal = counts.get(header_raw) || 1;
    const occurrence = (seen.get(header_raw) || 0) + 1;
    seen.set(header_raw, occurrence);

    const trimmed = header_raw.trim();
    let header_display: string;
    if (!trimmed) {
      header_display = `עמודה ${index + 1} (ללא כותרת)`;
    } else if (dupTotal > 1) {
      header_display = `${trimmed} (עמודה ${index + 1})`;
    } else {
      header_display = trimmed;
    }

    return {
      index,
      column_id: columnIdForIndex(index),
      header_raw,
      header_display,
    };
  });
}

export function displayQuestionFromRawKey(key: string): string {
  const decoded = decodeRawAnswerKey(key);
  const header = decoded.header;
  const trimmed = header.trim();
  if (decoded.legacy) return trimmed || key;
  if (!trimmed) return `עמודה ${(decoded.index ?? 0) + 1} (ללא כותרת)`;
  // Always include column number for stable-id keys so duplicates stay distinguishable in UI.
  return `${trimmed} (עמודה ${(decoded.index ?? 0) + 1})`;
}
