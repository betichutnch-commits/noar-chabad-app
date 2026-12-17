import { describe, expect, it } from "vitest";
import {
  applyEquipmentDetailToCondition,
  emptyEquipmentDetail,
  newEquipmentItem,
  validateEquipmentDetail,
} from "@/lib/medical/parentForm/equipment";
import { hashParentInviteToken, generateParentInviteToken } from "@/lib/medical/parentForm/token";
import { newConditionBlock } from "@/lib/medical/parentForm/conditionBlock";
import { mapConditionBlockToMedical, parentSourceLabel } from "@/lib/medical/parentForm/mapConditions";
import {
  emptyParentFormAnswers,
  otherConditionTitle,
  sanitizeParentFormAnswers,
  UNKNOWN_ANSWER,
} from "@/lib/medical/parentForm/types";
import { validateParentFormAnswers } from "@/lib/medical/parentForm/validate";
import { buildParentInviteMessage } from "@/lib/medical/parentForm/inviteMessage";
import type { MedicalCondition } from "@/lib/medical/types";

function filledAllergy(title: string, extras?: Partial<ReturnType<typeof newConditionBlock>>) {
  return newConditionBlock({
    title,
    life_threatening: "כן",
    exposure_modes: "בליעה",
    past_reactions: "פריחה",
    prevention_notes: "להימנע",
    event_recognition_signs: `סימנים ל${title}`,
    recognizes_symptoms: "כן",
    action_instructions: `הנחיות ל${title}`,
    equipment: emptyEquipmentDetail({
      needed: "כן",
      items: [newEquipmentItem(`ציוד-${title}`)],
      brought_by: "ההורה מביא",
      availability_responsibility: "ההורה",
      instructions_given: `שימוש בציוד של ${title}`,
    }),
    ...extras,
  });
}

describe("parent form invites", () => {
  it("generates opaque tokens that hash stably and do not embed identity", () => {
    const token = generateParentInviteToken();
    expect(token.length).toBeGreaterThan(20);
    expect(token).not.toMatch(/\d{5,}/);
    expect(hashParentInviteToken(token)).toHaveLength(64);
  });

  it("builds a manual-send message with the link and no medical details", () => {
    const msg = buildParentInviteMessage({
      youthFirstName: "נועה",
      token: "tok_test_abc",
      expiresAt: "2026-12-30T12:00:00.000Z",
      appOrigin: "http://localhost:3000",
    });
    expect(msg.link).toContain("/parent-medical/tok_test_abc");
    expect(msg.body).toContain("נועה");
    expect(msg.body).not.toMatch(/אלרג|אפיפן|verified_by/i);
  });

  it("allows unknown on clinical fields and creates completion hints", () => {
    const answers = emptyParentFormAnswers({
      filler_name: "אמא",
      filler_phone: "0501234567",
      first_name: "נועה",
      last_name: "כהן",
      consent_raw: "מאשרת שיתוף עם הצוות",
      has_allergy_yes_no: "כן",
      other_sensitivity_prompt: "לא",
      emergency_phones_raw: UNKNOWN_ANSWER,
    });
    answers.freshness_declaration = "כן";
    answers.unknown_fields = ["emergency_phones_raw"];
    answers.allergies = [
      filledAllergy("בוטנים", {
        event_recognition_signs: UNKNOWN_ANSWER,
        unknown_fields: ["event_recognition_signs"],
        action_instructions: UNKNOWN_ANSWER,
      }),
    ];
    answers.allergies[0].unknown_fields = ["event_recognition_signs", "action_instructions"];
    const v = validateParentFormAnswers(answers);
    expect(v.ok).toBe(true);
    expect(v.needsCompletion).toBe(true);
  });

  it("blocks submit when filler identity is missing", () => {
    const answers = emptyParentFormAnswers({
      first_name: "נועה",
      last_name: "כהן",
      has_allergy_yes_no: "לא",
      other_sensitivity_prompt: "לא",
      emergency_phones_raw: "0501112233",
      consent_raw: "מאשרת",
    });
    answers.freshness_declaration = "כן";
    const v = validateParentFormAnswers(answers);
    expect(v.ok).toBe(false);
    expect(v.errors.some((e) => e.includes("הורה"))).toBe(true);
  });

  it("requires equipment item details when needed=yes", () => {
    const answers = emptyParentFormAnswers({
      filler_name: "אמא",
      filler_phone: "0501234567",
      first_name: "נועה",
      last_name: "כהן",
      consent_raw: "מאשרת שיתוף עם הצוות",
      has_allergy_yes_no: "כן",
      other_sensitivity_prompt: "לא",
      emergency_phones_raw: "0501112233",
    });
    answers.freshness_declaration = "כן";
    answers.allergies = [
      filledAllergy("בוטנים", {
        equipment: emptyEquipmentDetail({ needed: "כן", items: [newEquipmentItem()] }),
      }),
    ];
    const missing = validateParentFormAnswers(answers);
    expect(missing.ok).toBe(false);

    answers.allergies = [filledAllergy("בוטנים")];
    const ok = validateParentFormAnswers(answers);
    expect(ok.ok).toBe(true);
  });

  it("maps multi-allergy blocks with isolated instructions and equipment", () => {
    const source = parentSourceLabel({
      fillerName: "אמא",
      filledAtIso: "2026-12-17T10:00:00.000Z",
      inviteId: "abcd1234-xxxx",
    });
    const a = mapConditionBlockToMedical({
      block: filledAllergy("בוטנים"),
      kind: "allergy",
      id: "a1",
      sourceLabel: source,
      filledAtIso: "2026-12-17T10:00:00.000Z",
    });
    const b = mapConditionBlockToMedical({
      block: filledAllergy("שומשום"),
      kind: "allergy",
      id: "a2",
      sourceLabel: source,
      filledAtIso: "2026-12-17T10:00:00.000Z",
    });
    expect(a.triggers_raw).toBe("בוטנים");
    expect(b.triggers_raw).toBe("שומשום");
    expect(a.event_recognition_signs).toContain("בוטנים");
    expect(b.event_recognition_signs).toContain("שומשום");
    expect(a.symptom_instructions).toContain("בוטנים");
    expect(b.symptom_instructions).toContain("שומשום");
    expect(a.equipment_description).toContain("בוטנים");
    expect(b.equipment_description).toContain("שומשום");
    expect(a.symptom_instructions).not.toContain("שומשום");
    expect(a.action_instructions_source_kind).toBe("parent_said");
    expect(a.risk_source_kind).toBe("parent_report");
    // Equipment usage stays out of action instructions text as the primary content
    expect(a.prevention_and_equipment).toMatch(/הוראות שימוש בפריט הציוד/);
  });

  it("does not require other-medical fields when prompt is no", () => {
    const answers = emptyParentFormAnswers({
      filler_name: "אמא",
      filler_phone: "0501234567",
      first_name: "נועה",
      last_name: "כהן",
      consent_raw: "מאשרת שיתוף עם הצוות",
      has_allergy_yes_no: "לא",
      other_sensitivity_prompt: "לא",
      emergency_phones_raw: "0501112233",
    });
    answers.freshness_declaration = "כן";
    answers.other_conditions = [newConditionBlock()];
    const v = validateParentFormAnswers(answers);
    expect(v.ok).toBe(true);
    expect(sanitizeParentFormAnswers(answers).other_conditions).toHaveLength(0);
  });

  it("titles other medical blocks by name after fill", () => {
    expect(otherConditionTitle("", 0)).toBe("פרטי המצב הרפואי");
    expect(otherConditionTitle("אסטמה", 0)).toBe("פרטי המצב הרפואי: אסטמה");
  });

  it("treats explicit unknown equipment as completion, not hard error", () => {
    const v = validateEquipmentDetail(
      emptyEquipmentDetail({ needed: UNKNOWN_ANSWER, unknown_fields: ["needed"] }),
      "אלרגיה",
    );
    expect(v.errors).toHaveLength(0);
    expect(v.completionHints.length).toBeGreaterThan(0);
  });

  it("maps equipment without inventing dosage", () => {
    const base: MedicalCondition = {
      id: "c1",
      condition_kind: "allergy",
      description_raw: "אלרגיה",
      life_threatening: "yes",
      equipment_needed: "not_provided",
      brings_own_equipment: "not_provided",
      provenance: "parent_said",
    };
    const mapped = applyEquipmentDetailToCondition(
      base,
      emptyEquipmentDetail({
        needed: "כן",
        items: [newEquipmentItem("מזרק"), newEquipmentItem("משאף")],
        brought_by: "ההורה מביא",
        availability_responsibility: "ההורה",
        instructions_given: "לפי דף שנמסר",
      }),
    );
    expect(mapped.equipment_description).toContain("מזרק");
    expect(mapped.prevention_and_equipment).toMatch(/ללא הסקת מינון|הוראות שימוש/);
  });
});
