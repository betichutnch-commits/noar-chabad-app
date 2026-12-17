export type MedicalAuditAction =
  | "view_case"
  | "view_document"
  | "view_staff_card"
  | "change_case"
  | "approve_publish"
  | "unpublish"
  | "export"
  | "manage_grant";

export type MedicalAuditEntry = {
  actor_id: string;
  action: MedicalAuditAction;
  target_type: string;
  target_id?: string | null;
  youth_id?: string | null;
  /** Minimal meta only — never full PHI / raw medical answers. */
  meta?: Record<string, string | number | boolean | null>;
};

/**
 * All case/document reads must go through audited server helpers.
 * Direct table/storage reads that skip this path are a policy violation.
 */
export function buildAuditInsert(entry: MedicalAuditEntry) {
  return {
    actor_id: entry.actor_id,
    action: entry.action,
    target_type: entry.target_type,
    target_id: entry.target_id ?? null,
    youth_id: entry.youth_id ?? null,
    meta: entry.meta ?? {},
  };
}
