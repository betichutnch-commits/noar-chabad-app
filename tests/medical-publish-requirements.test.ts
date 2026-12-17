import { describe, expect, it } from "vitest";
import { buildCompletionQuestions } from "@/lib/medical/completionQuestions";
import { NA_EXEMPTION_POLICY } from "@/lib/medical/publishGatePolicy";
import {
  completeAllergyCondition,
  completeOtherCondition,
  publishReadyFile,
} from "@/lib/medical/publishTestFixtures";
import { buildPublishedCardGapReport } from "@/lib/medical/publishedCardsGapReport";
import { computePublishBlockers } from "@/lib/medical/staffCard";
import {
  REQUIREMENT_STATUS_LABELS,
  evaluatePublishRequirements,
  toneForRequirementStatus,
} from "@/lib/medical/publishRequirements";

describe("medical publish document requirements", () => {
  it("allows publish when a full allergy case meets organizational gates", () => {
    expect(computePublishBlockers(publishReadyFile())).toEqual([]);
  });

  it("ignores inactive conditions for publish blockers and keeps active ones", () => {
    const file = publishReadyFile({
      conditions: [
        completeAllergyCondition({ id: "active" }),
        completeAllergyCondition({
          id: "inactive",
          is_active: false,
          exposure_modes: null,
          prevention_and_equipment: null,
          event_recognition_signs: null,
          symptom_instructions: null,
        }),
      ],
    });
    expect(computePublishBlockers(file)).toEqual([]);
  });

  it("blocks a gappy allergy and passes a complete one", () => {
    const gappy = publishReadyFile({
      conditions: [
        completeAllergyCondition({
          id: "gappy",
          exposure_modes: null,
          prevention_and_equipment: null,
          event_recognition_signs: null,
          symptom_instructions: null,
          symptom_instructions_origin: null,
          action_instructions_source_kind: null,
          action_instructions_source_at: null,
          life_threatening: "not_provided",
          risk_determination_source: null,
          risk_source_kind: null,
          risk_source_at: null,
        }),
      ],
    });
    const codes = computePublishBlockers(gappy).map((b) => b.code);
    expect(codes).toContain("missing_exposure_modes");
    expect(codes).toContain("prevention_missing");
    expect(codes).toContain("event_recognition_missing");
    expect(codes).toContain("action_instructions_missing");
    expect(codes).toContain("risk_severity_unclear");
    expect(computePublishBlockers(publishReadyFile())).toEqual([]);
  });

  it("does not require allergy exposure modes for a non-allergy condition", () => {
    expect(
      computePublishBlockers(
        publishReadyFile({ conditions: [completeOtherCondition()] }),
      ).map((b) => b.code),
    ).not.toContain("missing_exposure_modes");
  });

  it("disallows allergy risk N/A; allows reason N/A for other_sensitivity", () => {
    expect(NA_EXEMPTION_POLICY.allergy.risk_severity).toBe("never");
    expect(NA_EXEMPTION_POLICY.other_sensitivity.risk_severity).toBe("reason");

    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              life_threatening: "not_applicable",
              na_reasons: { risk_severity: "טקסט חופשי לא מספיק" },
            }),
          ],
        }),
      ).map((b) => b.code),
    ).toContain("risk_severity_na_not_allowed");

    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [
            completeOtherCondition({
              life_threatening: "not_applicable",
              risk_source_kind: null,
              risk_source_at: null,
              risk_determination_source: null,
              na_reasons: { risk_severity: "רגישות קלה ללא דירוג מסכן חיים לפי הורה" },
            }),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("does not let equipment N/A reason bypass equipment_needed=yes", () => {
    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              equipment_needed: "yes",
              brings_own_equipment: "not_provided",
              equipment_description: null,
              equipment_availability_checker: null,
              na_reasons: { equipment: "ניסיון פטור שגוי" },
            }),
          ],
        }),
      ).map((b) => b.code),
    ).toContain("equipment_details_missing");

    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              equipment_needed: "no",
            }),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("requires identified source + date for action instructions; rejects bare labels", () => {
    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              symptom_instructions_origin: "מסמך",
              action_instructions_source_kind: "from_document",
              action_instructions_source_at: "2026-01-01",
            }),
          ],
        }),
      ).map((b) => b.code),
    ).toContain("action_instructions_source_incomplete");

    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              action_instructions_source_at: null,
            }),
          ],
        }),
      ).map((b) => b.code),
    ).toContain("action_instructions_source_incomplete");
  });

  it("requires linked risk source kind + identifying text", () => {
    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              risk_determination_source: "מסמך",
              risk_source_kind: "medical_document",
              risk_source_at: "2026-01-01",
            }),
          ],
        }),
      ).map((b) => b.code),
    ).toContain("risk_source_missing");
  });

  it("treats equipment location as non-blocking; requires responsibility arrangement", () => {
    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              equipment_needed: "yes",
              brings_own_equipment: "yes",
              equipment_description: "אפיפן 0.3",
              equipment_availability_checker: "המדריכה האחראית",
              equipment_location: null,
              equipment_training_required: "no",
            }),
          ],
        }),
      ),
    ).toEqual([]);

    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              equipment_needed: "yes",
              brings_own_equipment: "yes",
              equipment_description: "אפיפן 0.3",
              equipment_availability_checker: null,
              equipment_location: "בתיק ביום הטיול",
            }),
          ],
        }),
      ).map((b) => b.code),
    ).toContain("equipment_details_missing");
  });

  it("marks generic equipment description as advisory only", () => {
    const file = publishReadyFile({
      conditions: [
        completeAllergyCondition({
          equipment_needed: "yes",
          brings_own_equipment: "yes",
          equipment_description: "כן",
          prevention_and_equipment: "כן",
          equipment_availability_checker: "מדריכה",
          equipment_training_required: "no",
        }),
      ],
    });
    // description "כן" fails descriptionOk in document completeness — empty after trim of generic?
    // evaluateDocumentEquipmentCompleteness only checks non-empty; generic is advisory after complete.
    // "כן" is non-empty so document gate passes; advisory fires.
    const blockers = computePublishBlockers(file);
    expect(blockers).toEqual([]);
    expect(
      evaluatePublishRequirements(file).some(
        (e) => e.code === "equipment_description_generic" && e.severity === "advisory",
      ),
    ).toBe(true);
  });

  it("requires documented activity-support decision when school aide is yes", () => {
    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              school_aide: "yes",
              activity_support_needed: "not_provided",
            }),
          ],
        }),
      ).map((b) => b.code),
    ).toContain("activity_support_decision_required");

    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              school_aide: "yes",
              activity_support_needed: "no",
            }),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("blocks when verified_by is missing on share/freshness/contact", () => {
    expect(
      computePublishBlockers(publishReadyFile({ share_verified_by: null })).map((b) => b.code),
    ).toContain("share_status_not_granted");
    expect(
      computePublishBlockers(publishReadyFile({ freshness_verified_by: null })).map((b) => b.code),
    ).toContain("freshness_not_verified");
    expect(
      computePublishBlockers(
        publishReadyFile({
          contacts: [
            {
              id: "ct-1",
              name: "הורה",
              relation: "אם",
              phone: "0501112233",
              needs_review: false,
              verified_with_parent: true,
              verified_at: "2026-01-11T00:00:00.000Z",
              verified_by: null,
              verification_basis: "שיחה",
            },
          ],
        }),
      ).map((b) => b.code),
    ).toContain("no_verified_contact");
  });

  it("applies different requirements to two conditions in one case", () => {
    const blockers = computePublishBlockers(
      publishReadyFile({
        conditions: [
          completeAllergyCondition({ id: "a1" }),
          completeOtherCondition({ id: "o1", prevention_and_equipment: null }),
        ],
      }),
    );
    expect(blockers.some((b) => b.code === "prevention_missing" && b.condition_id === "o1")).toBe(
      true,
    );
    expect(blockers.some((b) => b.condition_id === "a1")).toBe(false);
  });

  it("accepts explicit no past events as a valid answer", () => {
    expect(
      computePublishBlockers(
        publishReadyFile({
          conditions: [completeAllergyCondition({ past_events_background: "לא היו אירועים בעבר" })],
        }),
      ),
    ).toEqual([]);
  });

  it("blocks open identity conflict", () => {
    expect(
      computePublishBlockers(
        publishReadyFile({
          flags: [
            {
              id: "f1",
              code: "identity_conflict",
              explanation: "סתירת שם מול ת.ז.",
              status: "open",
            },
          ],
        }),
      ).map((b) => b.code),
    ).toContain("blocking_open_flags");
  });

  it("builds a read-only gap report without mutating published snapshots", () => {
    const file = publishReadyFile({
      approved_card: {
        version_id: "v-published",
        approved_at: "2026-02-01T00:00:00.000Z",
        based_on_draft_hash: "hash-old",
        published: true,
        unpublish_reason: null,
        snapshot: {
          first_name: "תמר",
          last_name: "בדיקה",
          department: "בת מלך",
          branch_raw: "לוד",
          grade: "ו׳",
          freshness_status: "verified_with_parent",
          share_status: "granted",
          conditions: [],
          emergency_contacts: [],
        },
      },
      conditions: [completeAllergyCondition({ exposure_modes: null })],
    });
    const before = JSON.stringify(file.approved_card);
    const report = buildPublishedCardGapReport(file);
    expect(report.draft_blockers.map((b) => b.code)).toContain("missing_exposure_modes");
    expect(JSON.stringify(file.approved_card)).toBe(before);
  });

  it("maps requirement statuses to red/yellow field tones", () => {
    expect(toneForRequirementStatus("missing", "blocking")).toBe("blocking");
    expect(toneForRequirementStatus("needs_clarification", "advisory")).toBe("advisory");
    expect(toneForRequirementStatus("completed", "blocking")).toBeNull();
    expect(REQUIREMENT_STATUS_LABELS.missing).toBe("חסר");
  });

  it("keeps school-aide follow-up as blocking decision when unchecked", () => {
    const questions = buildCompletionQuestions(
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            school_aide: "yes",
            activity_support_needed: "not_provided",
          }),
        ],
      }),
    );
    expect(questions.some((q) => q.code === "activity_support_decision_required")).toBe(true);
  });
});
