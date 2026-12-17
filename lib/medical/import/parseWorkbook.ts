import * as XLSX from "xlsx";
import {
  buildParsedColumns,
  encodeRawAnswerKey,
  type ParsedImportColumn,
} from "@/lib/medical/import/columnKeys";

export type ParsedSheet = {
  name: string;
  /** Stable column metadata (index + exact header). */
  columns: ParsedImportColumn[];
  /**
   * @deprecated Prefer `columns`. Kept as header_raw list (may contain duplicates/empties)
   * for older callers; UI should use columns[].header_display.
   */
  headers: string[];
  /**
   * Every cell coerced to text — IDs/phones keep leading zeros / free text.
   * Keys are stable `c{index}::{header_raw}` — never plain duplicate headers.
   */
  rows: Array<Record<string, string>>;
};

export type ParsedWorkbook = {
  fileName: string;
  sheets: ParsedSheet[];
};

function cellToText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

export function parseWorkbookBuffer(buffer: ArrayBuffer | Buffer, fileName: string): ParsedWorkbook {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const sheets: ParsedSheet[] = workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    const matrix = XLSX.utils.sheet_to_json<(string | number | boolean | Date | null)[]>(sheet, {
      header: 1,
      defval: "",
      raw: true,
      blankrows: false,
    }) as unknown[][];

    if (!matrix.length) {
      return { name, columns: [], headers: [], rows: [] };
    }

    // Keep exact header cell text (including trailing spaces / quotes). Do NOT
    // rename empties to עמודה_N here — empties stay "" and are disambiguated via column_id.
    const headerRow = (matrix[0] || []).map((h) => cellToText(h));
    // Drop trailing completely-unused empty header cells only when the entire
    // column is empty across all data rows (keeps intentional empty test columns
    // that still have values, and keeps empty headers that appear mid-sheet).
    let lastUseful = headerRow.length - 1;
    while (lastUseful >= 0) {
      const headerEmpty = !String(headerRow[lastUseful] ?? "").trim();
      const colHasValue = matrix.slice(1).some((line) => {
        const v = cellToText((line as unknown[])[lastUseful]);
        return String(v).trim() !== "";
      });
      if (!headerEmpty || colHasValue) break;
      lastUseful -= 1;
    }
    const clippedHeaders = headerRow.slice(0, Math.max(lastUseful + 1, 0));
    const columns = buildParsedColumns(clippedHeaders);

    const rows = matrix
      .slice(1)
      .map((line) => {
        const record: Record<string, string> = {};
        columns.forEach((col) => {
          const value = cellToText((line as unknown[])[col.index]);
          record[encodeRawAnswerKey(col.index, col.header_raw)] = value;
        });
        return record;
      })
      .filter((row) => Object.values(row).some((v) => String(v).trim() !== ""));

    return {
      name,
      columns,
      headers: columns.map((c) => c.header_raw),
      rows,
    };
  });

  return { fileName, sheets };
}
