import type { StaffCardSnapshot } from "@/lib/medical/staffCard";

export type ApprovedSheetSource = {
  version_id: string;
  approved_at: string;
  snapshot: StaffCardSnapshot;
};

/**
 * After publish, the printable sheet must use the immutable approved snapshot
 * (PDF enabled). Draft preview is only for pre-approval / re-approval review.
 */
export function shouldShowApprovedSheet(params: {
  isPublished: boolean;
  hasPendingUpdate: boolean;
  forceShowApproved: boolean;
  hasApprovedSnapshot: boolean;
  hasDraftPreview: boolean;
}): boolean {
  if (!params.isPublished || !params.hasApprovedSnapshot) return false;
  if (!params.hasPendingUpdate) return true;
  if (params.forceShowApproved) return true;
  // Pending draft exists but draft preview not loaded yet → keep approved PDF available.
  if (!params.hasDraftPreview) return true;
  return false;
}
