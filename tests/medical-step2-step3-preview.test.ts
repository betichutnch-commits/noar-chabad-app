import { describe, expect, it } from "vitest";
import {
  buildConditionDisplayTitle,
  syncDescriptionRawForSave,
} from "@/lib/medical/conditionDisplay";
import { buildStaffCardSnapshot } from "@/lib/medical/staffCard";
import { staffCardSnapshotToSheetData } from "@/components/medical/MedicalPreparationSheet";
import type { MedicalCondition, MedicalYouthFile } from "@/lib/medical/types";

function baseFile(conditions: MedicalCondition[]): MedicalYouthFile {
  return {
    youth_id: "noa-test",
    first_name: "נועה",
    last_name: "ברקאי (סינתטי־שני־מסלולים־אימות)",
    identity_number: "900000113",
    gender: "female",
    affiliations: [
      {
        id: "aff-1",
        department: "בת מלך",
        branch_raw: "ראשון לציון",
        branch_key: "rishon",
        grade: "ט׳",
        period_label: "תשפ״ו",
        is_active: true,
      },
    ],
    reports: [],
    conditions,
    contacts: [],
    flags: [],
    treatment_status: "in_review",
    freshness_status: "not_verified",
    freshness_verified_at: null,
    share_status: "needs_review",
    open_tasks: 0,
    draft_revision: 2,
  };
}

describe("step2 save → step3 draft preview allergen name", () => {
  it("syncs allergy description_raw from edited triggers_raw on save", () => {
    expect(
      syncDescriptionRawForSave({
        condition_kind: "allergy",
        triggers_raw: "מנגו",
        current_description_raw: "אלרגיה לקיווי",
      }),
    ).toBe("אלרגיה למנגו");

    // Other path: description stays independent of avoid/triggers.
    expect(
      syncDescriptionRawForSave({
        condition_kind: "other_sensitivity",
        triggers_raw: "אור חזק ומאמץ",
        current_description_raw: "מיגרנה",
      }),
    ).toBe("מיגרנה");
  });

  it("sheet title follows triggers_raw even when description_raw is stale", () => {
    const title = buildConditionDisplayTitle({
      condition_kind: "allergy",
      description_raw: "אלרגיה לקיווי",
      triggers_raw: "מנגו",
      kindLabel: "אלרגיה",
    });
    expect(title).toBe("אלרגיה למנגו");
    expect(title).not.toContain("קיווי");
  });

  it("after allergy name edit, draft snapshot/sheet shows new value; prior approved snapshot stays frozen", () => {
    const before: MedicalCondition = {
      id: "cond-allergy",
      condition_kind: "allergy",
      description_raw: "אלרגיה לקיווי",
      triggers_raw: "קיווי",
      life_threatening: "yes",
      equipment_needed: "yes",
      brings_own_equipment: "yes",
      provenance: "parent_said",
      exposure_modes: "אכילה ומגע",
      past_events_background: "שלפוחיות",
      prevention_and_equipment: "ציוד (נוסח הורה): כן — אפיפן ג׳וניור",
    };

    const approvedSnapshot = buildStaffCardSnapshot(baseFile([before]));
    expect(approvedSnapshot.conditions[0].triggers_raw).toBe("קיווי");

    const afterSave: MedicalCondition = {
      ...before,
      triggers_raw: "מנגו",
      description_raw: syncDescriptionRawForSave({
        condition_kind: "allergy",
        triggers_raw: "מנגו",
        current_description_raw: before.description_raw,
      }),
    };

    const draftSnapshot = buildStaffCardSnapshot(baseFile([afterSave]));
    expect(draftSnapshot.conditions[0].triggers_raw).toBe("מנגו");
    expect(draftSnapshot.conditions[0].description_raw).toBe("אלרגיה למנגו");

    const draftSheet = staffCardSnapshotToSheetData({
      snapshot: draftSnapshot,
      approvedAt: new Date().toISOString(),
      versionId: "טיוטה-3",
      mode: "draft",
    });
    expect(draftSheet.sensitivities[0].title).toBe("אלרגיה למנגו");
    expect(draftSheet.mode).toBe("draft");

    // Prior approved snapshot is unchanged until a new approve.
    const approvedSheet = staffCardSnapshotToSheetData({
      snapshot: approvedSnapshot,
      approvedAt: "2026-03-01T00:00:00.000Z",
      versionId: "1",
      mode: "approved",
    });
    expect(approvedSheet.sensitivities[0].title).toBe("אלרגיה לקיווי");
    expect(approvedSheet.mode).toBe("approved");
  });

  it("refresh path: rebuilding sheet from draft snapshot after save always shows new allergen", () => {
    const saved: MedicalCondition = {
      id: "1",
      provenance: "parent_said",
      condition_kind: "allergy",
      description_raw: "אלרגיה לפפאיה",
      triggers_raw: "פפאיה",
      life_threatening: "yes",
      equipment_needed: "yes",
      brings_own_equipment: "yes",
      exposure_modes: "אכילה",
      past_events_background: null,
      prevention_and_equipment: null,
    };

    // Simulate: stale in-memory approved ignored; fresh RPC draft used.
    const freshPreview = buildStaffCardSnapshot(baseFile([saved]));
    const sheet = staffCardSnapshotToSheetData({
      snapshot: freshPreview,
      approvedAt: new Date().toISOString(),
      versionId: "טיוטה-9",
      mode: "draft",
    });
    expect(sheet.sensitivities[0].title).toBe("אלרגיה לפפאיה");
  });
});
