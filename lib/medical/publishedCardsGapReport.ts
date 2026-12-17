/**
 * Read-only helper for comparing an already-published snapshot to current
 * organizational publish requirements. Never mutates published versions.
 */
import { computeDocumentPublishBlockers } from "@/lib/medical/publishRequirements";
import type { MedicalYouthFile, PublishBlocker } from "@/lib/medical/types";

export type PublishedCardGapReport = {
  youth_id: string;
  approved_version_id: string | null;
  approved_at: string | null;
  /** Blockers the current draft would hit under new gates. */
  draft_blockers: PublishBlocker[];
  /** Note: published snapshot is not rewritten; gaps are informational. */
  note: string;
};

export function buildPublishedCardGapReport(file: MedicalYouthFile): PublishedCardGapReport {
  return {
    youth_id: file.youth_id,
    approved_version_id: file.approved_card?.version_id || null,
    approved_at: file.approved_card?.approved_at || null,
    draft_blockers: computeDocumentPublishBlockers(file),
    note:
      "דוח קריאה בלבד. גרסה שפורסמה אינה משתנה אוטומטית; יש לפרסם מחדש רק אחרי השלמת טיוטה.",
  };
}
