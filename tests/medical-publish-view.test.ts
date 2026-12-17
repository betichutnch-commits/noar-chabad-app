import { describe, expect, it } from "vitest";
import { shouldShowApprovedSheet } from "@/lib/medical/publishView";
import { staffCardSnapshotToSheetData } from "@/components/medical/MedicalPreparationSheet";
import type { StaffCardSnapshot } from "@/lib/medical/staffCard";

const snapshot: StaffCardSnapshot = {
  first_name: "נועה",
  last_name: "ברקאי",
  department: "בת מלך",
  branch_raw: "ראשון לציון",
  grade: "ט׳",
  freshness_status: "verified_with_parent",
  share_status: "granted",
  conditions: [
    {
      condition_kind: "allergy",
      description_raw: "אלרגיה למנגו",
      triggers_raw: "מנגו",
      life_threatening: "yes",
      equipment_needed: "yes",
      brings_own_equipment: "yes",
    },
  ],
  emergency_contacts: [{ name: "הורה", relation: "אם", phone: "0501111222" }],
};

describe("publish view ↔ PDF sync", () => {
  it("after publish without pending draft, shows approved sheet (PDF unlocked)", () => {
    expect(
      shouldShowApprovedSheet({
        isPublished: true,
        hasPendingUpdate: false,
        forceShowApproved: false,
        hasApprovedSnapshot: true,
        hasDraftPreview: true, // leftover draft in memory must NOT win
      }),
    ).toBe(true);

    const sheet = staffCardSnapshotToSheetData({
      snapshot,
      approvedAt: "2026-03-15T12:00:00.000Z",
      versionId: "ver-1",
      mode: "approved",
    });
    expect(sheet.mode).toBe("approved");
    expect(sheet.versionNumber).toContain("מאושרת");
  });

  it("draft preview stays draft and PDF stays locked until approve", () => {
    expect(
      shouldShowApprovedSheet({
        isPublished: false,
        hasPendingUpdate: false,
        forceShowApproved: false,
        hasApprovedSnapshot: false,
        hasDraftPreview: true,
      }),
    ).toBe(false);

    const sheet = staffCardSnapshotToSheetData({
      snapshot,
      approvedAt: new Date().toISOString(),
      versionId: "טיוטה-3",
      mode: "draft",
    });
    expect(sheet.mode).toBe("draft");
  });

  it("with pending update, draft wins unless forced approved PDF view", () => {
    expect(
      shouldShowApprovedSheet({
        isPublished: true,
        hasPendingUpdate: true,
        forceShowApproved: false,
        hasApprovedSnapshot: true,
        hasDraftPreview: true,
      }),
    ).toBe(false);

    expect(
      shouldShowApprovedSheet({
        isPublished: true,
        hasPendingUpdate: true,
        forceShowApproved: true,
        hasApprovedSnapshot: true,
        hasDraftPreview: true,
      }),
    ).toBe(true);
  });
});
