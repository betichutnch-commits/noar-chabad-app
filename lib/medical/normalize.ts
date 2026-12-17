/** Normalize department for scope comparison (preserve Hebrew letters; collapse whitespace). */
export function normalizeDepartmentKey(raw?: string | null): string | null {
  const value = String(raw || "")
    .trim()
    .replace(/״/g, '"')
    .replace(/\s+/g, " ");
  return value || null;
}

/**
 * Normalize branch for scope matching only.
 * Variants stay as separate keys — we never auto-merge spellings into one grant scope.
 */
export function normalizeBranchKey(raw?: string | null): string | null {
  const value = String(raw || "")
    .trim()
    .replace(/״/g, '"')
    .replace(/׳/g, "'")
    .replace(/\s+/g, " ")
    .toLowerCase();
  return value || null;
}

export function normalizeIdentityNumber(raw?: string | null): string | null {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return null;
  return digits;
}

export function isPlausibleIdentityNumber(raw?: string | null): boolean {
  const id = normalizeIdentityNumber(raw);
  return Boolean(id && id.length >= 8 && id.length <= 9);
}
