import {
  MEDICAL_IMPORT_FIELDS,
  type MedicalImportFieldKey,
  suggestFieldForHeader,
} from "@/lib/medical/import/fields";
import {
  decodeRawAnswerKey,
  type ParsedImportColumn,
} from "@/lib/medical/import/columnKeys";

/** column_id (`c0`…) → canonical field key, or null to keep as unknown-only in raw_answers */
export type ColumnMapping = Record<string, MedicalImportFieldKey | null>;

/** @deprecated Prefer autoMapColumns — header-only mapping loses duplicates. */
export function autoMapHeaders(headers: string[]): ColumnMapping {
  const fakeColumns: ParsedImportColumn[] = headers.map((header_raw, index) => ({
    index,
    column_id: `c${index}`,
    header_raw,
    header_display: header_raw.trim() || `עמודה ${index + 1}`,
  }));
  return autoMapColumns(fakeColumns);
}

export function autoMapColumns(columns: ParsedImportColumn[]): ColumnMapping {
  const used = new Set<MedicalImportFieldKey>();
  const headerCounts = new Map<string, number>();
  for (const col of columns) {
    headerCounts.set(col.header_raw, (headerCounts.get(col.header_raw) || 0) + 1);
  }

  const mapping: ColumnMapping = {};
  for (const col of columns) {
    const suggested = suggestFieldForHeader(col.header_raw);
    if (suggested && !used.has(suggested)) {
      mapping[col.column_id] = suggested;
      used.add(suggested);
    } else {
      // Duplicate header targeting an already-used field → keep unmapped (still in raw_answers).
      mapping[col.column_id] = null;
    }
    // Convenience / legacy: also index unique non-empty headers by exact text.
    // Duplicate headers must NOT share a header-text mapping key (would collide).
    if ((headerCounts.get(col.header_raw) || 0) === 1 && col.header_raw.trim()) {
      mapping[col.header_raw] = mapping[col.column_id];
    }
  }
  return mapping;
}

export function applyMapping(
  row: Record<string, string>,
  mapping: ColumnMapping,
): {
  mapped: Partial<Record<MedicalImportFieldKey, string>>;
  raw_answers: Record<string, string>;
  unmapped_headers: string[];
} {
  const mapped: Partial<Record<MedicalImportFieldKey, string>> = {};
  const raw_answers: Record<string, string> = {};
  const unmapped_headers: string[] = [];

  for (const [key, value] of Object.entries(row)) {
    // Always preserve original key → value in raw_answers (source of truth).
    raw_answers[key] = value;

    const decoded = decodeRawAnswerKey(key);
    const columnId = decoded.column_id;
    const fieldFromColumn = columnId ? mapping[columnId] : undefined;
    // Legacy rows / tests may still pass mapping keyed by plain header.
    const fieldFromHeader = mapping[key] ?? mapping[decoded.header] ?? null;
    const field = fieldFromColumn !== undefined ? fieldFromColumn : fieldFromHeader;

    if (field) {
      // First mapped value wins — duplicates stay in raw_answers only.
      if (mapped[field] === undefined) {
        mapped[field] = value;
      }
    } else {
      unmapped_headers.push(decoded.header || key);
    }
  }

  return { mapped, raw_answers, unmapped_headers };
}

export function mappingCoverage(mapping: ColumnMapping): {
  mappedCount: number;
  unmappedCount: number;
  missingRequired: MedicalImportFieldKey[];
} {
  const values = Object.values(mapping);
  const mappedKeys = new Set(values.filter(Boolean) as MedicalImportFieldKey[]);
  const missingRequired = MEDICAL_IMPORT_FIELDS.filter((f) => f.required && !mappedKeys.has(f.key)).map(
    (f) => f.key,
  );
  return {
    mappedCount: mappedKeys.size,
    unmappedCount: values.filter((v) => v == null).length,
    missingRequired,
  };
}
