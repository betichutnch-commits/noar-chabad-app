import { isPlausibleIdentityNumber, normalizeIdentityNumber } from "@/lib/medical/normalize";

export type YouthIdentityFields = {
  identity_number?: string | null;
  first_name?: string | null;
  last_name?: string | null;
};

export type IdentityMatchResult =
  | { status: "no_identity" }
  | { status: "match"; youth_id: string }
  | { status: "create_new" }
  | {
      status: "needs_review";
      youth_id: string;
      reason: string;
    };

function namesConflict(a: YouthIdentityFields, b: YouthIdentityFields): boolean {
  const aFirst = String(a.first_name || "").trim();
  const aLast = String(a.last_name || "").trim();
  const bFirst = String(b.first_name || "").trim();
  const bLast = String(b.last_name || "").trim();
  if (!aFirst || !aLast || !bFirst || !bLast) return false;
  return aFirst !== bFirst || aLast !== bLast;
}

/**
 * Valid identity numbers may match an existing youth.
 * Significant identity conflicts → review; never auto-overwrite identity fields.
 */
export function resolveYouthIdentityMatch(
  incoming: YouthIdentityFields,
  existingByIdentity: Array<YouthIdentityFields & { id: string }>,
): IdentityMatchResult {
  const id = normalizeIdentityNumber(incoming.identity_number);
  if (!id || !isPlausibleIdentityNumber(id)) {
    return { status: "no_identity" };
  }

  const matches = existingByIdentity.filter(
    (row) => normalizeIdentityNumber(row.identity_number) === id,
  );

  if (matches.length === 0) {
    return { status: "create_new" };
  }

  if (matches.length > 1) {
    return {
      status: "needs_review",
      youth_id: matches[0].id,
      reason: "נמצאו כמה חניכים עם אותה ת.ז.",
    };
  }

  const existing = matches[0];
  if (namesConflict(incoming, existing)) {
    return {
      status: "needs_review",
      youth_id: existing.id,
      reason: "סתירה בשם מול תעודת זהות קיימת — אין עדכון אוטומטי",
    };
  }

  return { status: "match", youth_id: existing.id };
}
