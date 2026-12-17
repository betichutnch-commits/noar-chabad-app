/**
 * Staff card content is derived from a specific approved version (single source of truth).
 * Approve + publish must be atomic; reject if the draft hash changed since the UI loaded.
 */

export type ApprovePublishInput = {
  youth_id: string;
  snapshot: Record<string, unknown>;
  based_on_draft_hash: string;
  current_draft_hash: string;
  approved_by: string;
};

export type ApprovePublishResult =
  | {
      ok: true;
      version: {
        id: string;
        youth_id: string;
        snapshot: Record<string, unknown>;
        based_on_draft_hash: string;
        approved_by: string;
        published: true;
      };
      staff_card: {
        youth_id: string;
        approved_version_id: string;
        published: true;
      };
    }
  | { ok: false; error: string; code: "STALE_DRAFT" | "INVALID" };

export function prepareApproveAndPublish(input: ApprovePublishInput): ApprovePublishResult {
  if (!input.youth_id || !input.approved_by) {
    return { ok: false, error: "חסרים פרטי אישור", code: "INVALID" };
  }
  if (!input.based_on_draft_hash || input.based_on_draft_hash !== input.current_draft_hash) {
    return {
      ok: false,
      error: "הטיוטה התעדכנה מאז הפתיחה — יש לרענן ולאשר מחדש",
      code: "STALE_DRAFT",
    };
  }

  const versionId = `ver_${input.based_on_draft_hash.slice(0, 12)}`;
  return {
    ok: true,
    version: {
      id: versionId,
      youth_id: input.youth_id,
      snapshot: input.snapshot,
      based_on_draft_hash: input.based_on_draft_hash,
      approved_by: input.approved_by,
      published: true,
    },
    staff_card: {
      youth_id: input.youth_id,
      approved_version_id: versionId,
      published: true,
    },
  };
}

/** Card payload is always read from the approved version snapshot — never a separately edited copy. */
export function staffCardFromApprovedVersion(version: {
  id: string;
  snapshot: Record<string, unknown>;
  published: boolean;
}) {
  if (!version.published) return null;
  return {
    approved_version_id: version.id,
    content: version.snapshot,
  };
}
