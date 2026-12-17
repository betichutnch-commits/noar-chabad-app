import { describe, expect, it, beforeEach } from "vitest";
import { MEDICAL_DEMO_FILES } from "@/lib/medical/demoData";
import { DERIVED_DRAFT_MARKER } from "@/lib/medical/import/normalizeAnswers";
import { canEditMedicalCase, canViewFullCase } from "@/lib/medical/grants";
import { commitSuggestionAccept } from "@/lib/medical/ai/accept";
import { acceptDemoAi, generateDemoAi, resetDemoAiMemory } from "@/lib/medical/ai/demoStore";
import { buildSuggestionsForCondition } from "@/lib/medical/ai/generate";
import { documentedFieldOrigin } from "@/lib/medical/ai/origins";
import { canMutateAiSuggestions, canViewAiSuggestions } from "@/lib/medical/ai/permissions";
import { payloadContainsIdentifiers, redactConditionForAi } from "@/lib/medical/ai/redact";
import type { AiCaseState, StoredSuggestion } from "@/lib/medical/ai/types";
import type { MedicalUserGrant, MedicalYouthFile } from "@/lib/medical/types";

const file = MEDICAL_DEMO_FILES["demo-youth-ai"] as MedicalYouthFile;

function grant(capability: MedicalUserGrant["capability"]): MedicalUserGrant {
  return {
    id: capability,
    user_id: "u",
    capability,
    scope_type: "all",
    department: null,
    branch_raw: null,
    branch_key: null,
  };
}

function caseState(): AiCaseState {
  const condition = file.conditions[0];
  const report = file.reports[0];
  const built = buildSuggestionsForCondition({
    youthId: file.youth_id,
    condition,
    report,
    draftRevision: 1,
  });
  return {
    youthId: file.youth_id,
    draftRevision: 1,
    conditions: structuredClone(file.conditions),
    reports: [{ id: report.id, raw_answers: structuredClone(report.raw_answers) }],
    suggestions: built.suggestions,
    followups: built.followups,
  };
}

describe("medical AI assist", () => {
  beforeEach(() => resetDemoAiMemory());

  it("redacts name and phone before the provider sees the payload", () => {
    const redacted = redactConditionForAi({
      condition: file.conditions[0],
      report: file.reports[0],
    });
    expect(payloadContainsIdentifiers(redacted, ["דנה", "0500000099", "200000099", "הורה סינתטי"])).toBe(
      false,
    );
    expect(redacted.answers.some((a) => a.field_key === "allergy_exposure_mode")).toBe(true);
    expect(redacted.conditionToken).not.toContain(file.youth_id);
  });

  it("uses this report's exposure text and does not borrow another case", () => {
    const built = buildSuggestionsForCondition({
      youthId: file.youth_id,
      condition: file.conditions[0],
      report: file.reports[0],
      draftRevision: 1,
    });
    const exposure = built.suggestions.find((s) => s.targetField === "exposure_modes");
    expect(exposure?.proposedText).toBe("אכילה ומגע ישיר");
    expect(exposure?.proposedText).not.toContain("שומשום על השולחן");
    expect(exposure?.proposedText).not.toContain("בוטנים");
    expect(exposure?.sourceAnswerRefs[0]?.field_key).toBe("allergy_exposure_mode");
    expect(exposure?.sourceAnswerRefs[0]?.parent_report_id).toBe("rep-ai");
    expect(exposure?.sourceValid).toBe(true);
    expect(built.banner).toContain("ללא מודל AI פעיל");
  });

  it("treats life-threatening without equipment as a neutral gap, not a drug suggestion", () => {
    const built = buildSuggestionsForCondition({
      youthId: file.youth_id,
      condition: file.conditions[0],
      report: file.reports[0],
      draftRevision: 1,
    });
    const gap = built.followups.find((f) => f.questionText.includes("הנחיות וציוד"));
    expect(gap?.kind).toBe("gap");
    expect(gap?.questionText).not.toMatch(/אפיפן|אדרנלין/);
    expect(built.suggestions.some((s) => s.targetField === "symptom_instructions")).toBe(false);
    expect(built.suggestions.some((s) => s.targetField === "exposure_modes" && s.sourceAnswerRefs.some((r) => r.field_key === "other_avoid"))).toBe(false);
  });

  it("does not treat draft-marker text as replaceable when origin is human", () => {
    const state = caseState();
    const condition = state.conditions[0];
    condition.prevention_and_equipment = `${DERIVED_DRAFT_MARKER} | נוסח שהצוות השאיר`;
    condition.section_field_origins = {
      ...condition.section_field_origins,
      prevention_and_equipment: "human",
    };
    expect(documentedFieldOrigin(condition, "prevention_and_equipment")).toBe("human");
    const fake: StoredSuggestion = {
      ...state.suggestions[0],
      id: "human-block",
      targetField: "prevention_and_equipment",
      baselineFieldValue: condition.prevention_and_equipment,
      baselineFieldOrigin: "human",
      proposedText: "טקסט חדש",
    };
    state.suggestions.push(fake);
    const result = commitSuggestionAccept(state, { suggestionId: fake.id, finalText: null });
    expect(result.outcome.ok).toBe(false);
    if (!result.outcome.ok) expect(result.outcome.code).toBe("human_field");
    expect(result.state.conditions[0].prevention_and_equipment).toContain("הצוות השאיר");
    expect(result.state.draftRevision).toBe(1);
  });

  it("rejects a suggestion with no valid source", () => {
    const state = caseState();
    const suggestion = state.suggestions.find((s) => s.targetField === "exposure_modes")!;
    suggestion.sourceAnswerRefs = [];
    suggestion.sourceValid = false;
    suggestion.status = "blocked";
    const result = commitSuggestionAccept(state, { suggestionId: suggestion.id, finalText: null });
    expect(result.outcome.ok).toBe(false);
    if (!result.outcome.ok) expect(result.outcome.code).toBe("invalid_source");
    expect(result.state.conditions[0].exposure_modes).toBeNull();
  });

  it("requires re-review when the field or the source changed", () => {
    const changedField = caseState();
    changedField.conditions[0].exposure_modes = "עריכה אנושית באמצע";
    const fieldResult = commitSuggestionAccept(changedField, {
      suggestionId: changedField.suggestions.find((s) => s.targetField === "exposure_modes")!.id,
      finalText: null,
    });
    expect(fieldResult.outcome.ok).toBe(false);
    if (!fieldResult.outcome.ok) expect(fieldResult.outcome.code).toBe("stale_field");

    const changedSource = caseState();
    changedSource.reports[0].raw_answers = {
      ...changedSource.reports[0].raw_answers,
      allergy_exposure_mode: "שאיפה בלבד",
    };
    const sourceResult = commitSuggestionAccept(changedSource, {
      suggestionId: changedSource.suggestions.find((s) => s.targetField === "exposure_modes")!.id,
      finalText: null,
    });
    expect(sourceResult.outcome.ok).toBe(false);
    if (!sourceResult.outcome.ok) expect(sourceResult.outcome.code).toBe("stale_source");
    expect(sourceResult.state.draftRevision).toBe(1);
  });

  it("rolls back when accept fails after the field write", () => {
    const state = caseState();
    const id = state.suggestions.find((s) => s.targetField === "exposure_modes")!.id;
    const result = commitSuggestionAccept(state, { suggestionId: id, finalText: null }, {
      afterConditionWrite() {
        throw new Error("mid-accept");
      },
    });
    expect(result.outcome.ok).toBe(false);
    if (!result.outcome.ok) expect(result.outcome.code).toBe("rolled_back");
    expect(result.state.conditions[0].exposure_modes).toBeNull();
    expect(result.state.suggestions.find((s) => s.id === id)?.appliedAt).toBeNull();
    expect(result.state.draftRevision).toBe(1);
  });

  it("does not apply the same suggestion twice", () => {
    const state = caseState();
    const id = state.suggestions.find((s) => s.targetField === "exposure_modes")!.id;
    const first = commitSuggestionAccept(state, { suggestionId: id, finalText: null });
    expect(first.outcome.ok).toBe(true);
    const second = commitSuggestionAccept(first.state, { suggestionId: id, finalText: "שינוי שני" });
    expect(second.outcome.ok).toBe(false);
    if (!second.outcome.ok) expect(second.outcome.code).toBe("already_applied");
    expect(second.state.conditions[0].exposure_modes).toBe("אכילה ומגע ישיר");
    expect(second.state.draftRevision).toBe(2);
  });

  it("serializes concurrent accepts so only one write lands", async () => {
    const generated = generateDemoAi(file, "cond-ai-1");
    expect(generated.ok).toBe(true);
    if (!generated.ok) return;
    const id = generated.suggestions.find((s) => s.targetField === "exposure_modes")!.id;
    const [a, b] = await Promise.all([
      acceptDemoAi(file, id, null),
      acceptDemoAi(file, id, null),
    ]);
    const codes = [a.outcome.ok ? a.outcome.code : a.outcome.code, b.outcome.ok ? b.outcome.code : b.outcome.code];
    expect(codes.filter((code) => code === "applied")).toHaveLength(1);
    expect(codes.filter((code) => code === "already_applied")).toHaveLength(1);
    const applied = a.outcome.ok ? a : b;
    expect(applied.outcome.ok && applied.condition?.exposure_modes).toBe("אכילה ומגע ישיר");
  });

  it("blocks write for view_full_case without intake", () => {
    const scope = { department: "בת מלך", branch_key: null };
    const viewGrants = [grant("view_full_case")];
    const editGrants = [grant("intake")];
    expect(canViewFullCase(viewGrants, scope)).toBe(true);
    expect(canEditMedicalCase(viewGrants, scope)).toBe(false);
    expect(canViewAiSuggestions(viewGrants, scope)).toBe(true);
    expect(canMutateAiSuggestions(viewGrants, scope)).toBe(false);
    expect(canMutateAiSuggestions(editGrants, scope)).toBe(true);
  });
});
