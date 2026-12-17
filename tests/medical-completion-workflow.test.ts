import { describe, expect, it } from "vitest";
import { buildStaffCardSnapshot } from "@/lib/medical/staffCard";
import { staffCardSnapshotToSheetData } from "@/components/medical/MedicalPreparationSheet";
import {
  buildCaseWorkStatus,
  buildCompletionQuestions,
  EXISTING_PUBLISH_RULES,
  remainingRequiredLabel,
} from "@/lib/medical/completionQuestions";
import { MEDICAL_DEMO_CASES, MEDICAL_DEMO_FILES } from "@/lib/medical/demoData";
import { DERIVED_DRAFT_MARKER } from "@/lib/medical/import/normalizeAnswers";
import { publishReadyFile } from "@/lib/medical/publishTestFixtures";

describe("regular medical workflow (no AI)", () => {
  it("does not list the suspended AI demo case in the regular case list", () => {
    expect(MEDICAL_DEMO_CASES.some((c) => c.youth_id === "demo-youth-ai")).toBe(false);
    expect(MEDICAL_DEMO_FILES["demo-youth-ai"]).toBeTruthy();
  });

  it("maps a full questionnaire into document sections with source templates", () => {
    const file = MEDICAL_DEMO_FILES["demo-youth-1"];
    expect(file.conditions).toHaveLength(1);
    const allergy = file.conditions[0];
    expect(allergy.exposure_modes).toContain("אכילה ומגע");
    expect(allergy.past_events_background).toContain("פריחה");
    expect(allergy.prevention_and_equipment).toContain("ציוד (נוסח הורה): כן — אפיפן 0.3");
    expect(allergy.prevention_and_equipment).toContain(DERIVED_DRAFT_MARKER);
    expect(allergy.prevention_and_equipment).toContain("מקור הורה");
    expect(allergy.symptom_instructions).toBeNull();

    const snapshot = buildStaffCardSnapshot(file);
    const sheet = staffCardSnapshotToSheetData({
      snapshot,
      approvedAt: "2026-01-01T00:00:00.000Z",
      versionId: "טיוטה-1",
      mode: "draft",
    });
    expect(sheet.sensitivities[0].exposureModes).toContain("אכילה ומגע");
    expect(sheet.sensitivities[0].preventionAndEquipment).toContain("אפיפן");

    const questions = buildCompletionQuestions(file);
    expect(questions.some((q) => q.severity === "blocking")).toBe(true);
    expect(questions.some((q) => q.code === "call_requested")).toBe(true);
    expect(questions.some((q) => q.code === "equipment_details_missing" || q.code === "action_instructions_missing")).toBe(
      true,
    );
    expect(EXISTING_PUBLISH_RULES.length).toBeGreaterThan(0);

    const status = buildCaseWorkStatus({
      isPublished: false,
      hasPendingUpdate: false,
      questions,
    });
    expect(status.kind).toBe("needs_completions");
    expect(status.label).toBe("נדרשות השלמות");
    expect(remainingRequiredLabel(3)).toBe("נותרו 3 השלמות נדרשות");
    expect(remainingRequiredLabel(1)).toBe("נותרה השלמה נדרשת אחת");
  });

  it("shows only relevant completion questions for a gappy questionnaire", () => {
    const file = MEDICAL_DEMO_FILES["demo-youth-2"];
    expect(file.conditions).toHaveLength(1);
    const allergy = file.conditions[0];
    expect(allergy.exposure_modes).toBeNull();
    expect(allergy.prevention_and_equipment).toContain("ציוד (נוסח הורה): כן");
    expect(allergy.prevention_and_equipment).not.toMatch(/אפיפן|משאף/);

    const questions = buildCompletionQuestions(file);
    const codes = questions.map((q) => q.code);
    expect(codes).toContain("missing_exposure_modes");
    expect(codes.some((c) => c === "equipment_details_missing" || c === "equipment_needed_unclear")).toBe(
      true,
    );
    expect(codes).not.toContain("call_requested");
    expect(questions.some((q) => q.severity === "blocking" && q.code.includes("share"))).toBe(true);
    expect(questions.some((q) => q.code === "no_verified_contact")).toBe(true);
  });

  it("fills two separate conditions from one questionnaire without mixing paths", () => {
    const file = MEDICAL_DEMO_FILES["demo-youth-3"];
    expect(file.conditions).toHaveLength(2);
    const allergy = file.conditions.find((c) => c.condition_kind === "allergy")!;
    const other = file.conditions.find((c) => c.condition_kind === "other_sensitivity")!;
    expect(allergy.triggers_raw).toBe("שומשום");
    expect(allergy.exposure_modes).toBe("אכילה");
    expect(other.triggers_raw).toBe("מוצרי חלב");
    expect(other.exposure_modes).toBeNull();
    expect(other.past_events_background).toBe("כאבי בטן");
    expect(allergy.prevention_and_equipment).not.toContain("מוצרי חלב");
    expect(other.prevention_and_equipment).not.toContain("שומשום");

    const questions = buildCompletionQuestions(file);
    expect(questions.some((q) => q.code === "missing_exposure_modes" && q.title.includes("שומשום"))).toBe(
      false,
    );
    expect(questions.some((q) => q.code === "equipment_details_missing" || q.code === "action_instructions_missing")).toBe(
      true,
    );
    expect(questions.some((q) => q.code === "call_requested")).toBe(false);

    const snapshot = buildStaffCardSnapshot(file);
    expect(snapshot.conditions).toHaveLength(2);
    const sheet = staffCardSnapshotToSheetData({
      snapshot,
      approvedAt: "2026-01-01T00:00:00.000Z",
      versionId: "טיוטה-2",
      mode: "draft",
    });
    expect(sheet.sensitivities).toHaveLength(2);
  });

  it("marks ready_for_review only when no blocking completions remain", () => {
    const file = publishReadyFile();
    const questions = buildCompletionQuestions(file);
    expect(questions.every((q) => q.severity !== "blocking")).toBe(true);
    const status = buildCaseWorkStatus({
      isPublished: false,
      hasPendingUpdate: false,
      questions,
    });
    expect(status.kind).toBe("ready_for_review");
    expect(status.label).toBe("מוכן לבדיקה ואישור");
  });

  it("shows short blocking tasks without system codes in staff-facing copy", () => {
    const file = MEDICAL_DEMO_FILES["demo-youth-2"];
    const questions = buildCompletionQuestions(file);
    const blockingTitles = questions.filter((q) => q.severity === "blocking").map((q) => q.title);
    expect(blockingTitles.slice(0, 3)).toEqual([
      "תיעוד אישור שיתוף מההורה",
      "אימות שהמידע עדכני",
      "השלמה ואימות של איש קשר לחירום",
    ]);
    const staffCopy = [
      ...EXISTING_PUBLISH_RULES,
      ...questions.map((q) => `${q.title} ${q.triggerAnswer} ${q.howToComplete}`),
    ].join(" ");
    expect(staffCopy).not.toMatch(/share_status_not_granted|granted|verified_with_parent|freshness_not_verified|no_verified_contact/);
  });
});
