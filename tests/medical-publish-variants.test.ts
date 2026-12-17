import { describe, expect, it } from "vitest";
import {
  completeAllergyCondition,
  completeOtherCondition,
  publishReadyFile,
} from "@/lib/medical/publishTestFixtures";
import { computePublishBlockers } from "@/lib/medical/staffCard";
import { evaluatePublishRequirements } from "@/lib/medical/publishRequirements";

/** Every organizational blocking code the UI/RPC may emit (excluding advisory). */
export const ALL_BLOCKING_CODES = [
  "identity_conflict_open",
  "identity_or_affiliation_missing",
  "share_status_not_granted",
  "freshness_not_verified",
  "no_verified_contact",
  "blocking_open_flags",
  "condition_description_missing",
  "allergy_triggers_missing",
  "risk_severity_unclear",
  "risk_source_missing",
  "risk_severity_na_without_reason",
  "risk_severity_na_not_allowed",
  "missing_exposure_modes",
  "exposure_equals_trigger",
  "prevention_missing",
  "prevention_not_needed_undocumented",
  "event_recognition_missing",
  "event_recognition_na_without_reason",
  "event_recognition_na_not_allowed",
  "action_instructions_missing",
  "action_instructions_source_incomplete",
  "action_instructions_na_without_reason",
  "action_instructions_na_not_allowed",
  "equipment_needed_unclear",
  "equipment_details_missing",
  "equipment_na_without_reason",
  "activity_support_decision_required",
  "activity_support_missing",
] as const;

function codesOf(file: ReturnType<typeof publishReadyFile>) {
  return computePublishBlockers(file).map((b) => b.code).sort();
}

describe("equipment publish variations", () => {
  it("not_provided / unclear block", () => {
    expect(
      codesOf(
        publishReadyFile({
          conditions: [completeAllergyCondition({ equipment_needed: "not_provided" })],
        }),
      ),
    ).toContain("equipment_needed_unclear");
    expect(
      codesOf(
        publishReadyFile({
          conditions: [completeAllergyCondition({ equipment_needed: "unclear" })],
        }),
      ),
    ).toContain("equipment_needed_unclear");
  });

  it("no = explicit not required passes", () => {
    expect(
      codesOf(
        publishReadyFile({
          conditions: [completeAllergyCondition({ equipment_needed: "no" })],
        }),
      ),
    ).toEqual([]);
  });

  it("not_applicable without reason blocks; with reason passes", () => {
    expect(
      codesOf(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              equipment_needed: "not_applicable",
              na_reasons: {},
            }),
          ],
        }),
      ),
    ).toContain("equipment_na_without_reason");
    expect(
      codesOf(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              equipment_needed: "not_applicable",
              na_reasons: { equipment: "לא נדרש ציוד לפי דיווח הורה" },
            }),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("yes requires description, who brings, responsibility — location optional", () => {
    expect(
      codesOf(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              equipment_needed: "yes",
              brings_own_equipment: "not_provided",
              equipment_description: null,
              equipment_availability_checker: null,
              equipment_location: "בתיק ביום הטיול",
              na_reasons: { equipment: "לא אמור לעקוף" },
            }),
          ],
        }),
      ),
    ).toContain("equipment_details_missing");

    expect(
      codesOf(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              equipment_needed: "yes",
              brings_own_equipment: "yes",
              equipment_description: "אפיפן 0.3",
              equipment_availability_checker: "מדריכה אחראית",
              equipment_location: null,
              equipment_training_required: "no",
            }),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("yes + training required without plan blocks", () => {
    expect(
      codesOf(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              equipment_needed: "yes",
              brings_own_equipment: "yes",
              equipment_description: "אפיפן",
              equipment_availability_checker: "מדריכה",
              equipment_training_required: "yes",
              equipment_training_plan: null,
            }),
          ],
        }),
      ),
    ).toContain("equipment_details_missing");
  });

  it("generic description is advisory only when details otherwise complete", () => {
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
    expect(computePublishBlockers(file)).toEqual([]);
    expect(
      evaluatePublishRequirements(file).some(
        (e) => e.code === "equipment_description_generic" && e.severity === "advisory",
      ),
    ).toBe(true);
  });
});

describe("activity support decision variations", () => {
  it("school_aide=yes + not_provided/unclear requires decision", () => {
    expect(
      codesOf(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              school_aide: "yes",
              activity_support_needed: "not_provided",
            }),
          ],
        }),
      ),
    ).toContain("activity_support_decision_required");
    expect(
      codesOf(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              school_aide: "yes",
              activity_support_needed: "unclear",
            }),
          ],
        }),
      ),
    ).toContain("activity_support_decision_required");
  });

  it("school_aide=yes + no (documented not needed) passes", () => {
    expect(
      codesOf(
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

  it("activity_support=yes without notes blocks; with notes passes", () => {
    expect(
      codesOf(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              school_aide: "no",
              activity_support_needed: "yes",
              activity_support_notes: null,
            }),
          ],
        }),
      ),
    ).toContain("activity_support_missing");
    expect(
      codesOf(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              school_aide: "yes",
              activity_support_needed: "yes",
              activity_support_notes: "ליווי צמוד בפעילות · מדריכה",
            }),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("not_checked without school aide does not block", () => {
    expect(
      codesOf(
        publishReadyFile({
          conditions: [
            completeAllergyCondition({
              school_aide: "no",
              activity_support_needed: "not_provided",
            }),
          ],
        }),
      ),
    ).toEqual([]);
  });
});

describe("full blocking-code catalog coverage (TS)", () => {
  it("emits each catalog code from a dedicated fixture", () => {
    const seen = new Set<string>();

    const cases: Array<ReturnType<typeof publishReadyFile>> = [
      publishReadyFile({
        flags: [{ id: "f", code: "identity_conflict", explanation: "x", status: "open" }],
      }),
      publishReadyFile({ first_name: "", last_name: "", affiliations: [] }),
      publishReadyFile({ share_verified_by: null }),
      publishReadyFile({ freshness_verified_by: null }),
      publishReadyFile({ contacts: [] }),
      publishReadyFile({
        flags: [{ id: "f2", code: "equipment_unclear", explanation: "x", status: "open" }],
      }),
      publishReadyFile({
        conditions: [completeAllergyCondition({ description_raw: "" })],
      }),
      publishReadyFile({
        conditions: [completeAllergyCondition({ triggers_raw: "" })],
      }),
      publishReadyFile({
        conditions: [completeAllergyCondition({ life_threatening: "not_provided" })],
      }),
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            life_threatening: "yes",
            risk_determination_source: "מסמך",
            risk_source_kind: "medical_document",
            risk_source_at: "2026-01-01",
          }),
        ],
      }),
      publishReadyFile({
        conditions: [
          completeOtherCondition({
            life_threatening: "not_applicable",
            risk_source_kind: null,
            risk_source_at: null,
            risk_determination_source: null,
            na_reasons: {},
          }),
        ],
      }),
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            life_threatening: "not_applicable",
            risk_source_kind: null,
            risk_source_at: null,
            risk_determination_source: null,
          }),
        ],
      }),
      publishReadyFile({
        conditions: [completeAllergyCondition({ exposure_modes: null })],
      }),
      publishReadyFile({
        conditions: [
          completeAllergyCondition({ triggers_raw: "שומשום", exposure_modes: "שומשום" }),
        ],
      }),
      publishReadyFile({
        conditions: [completeAllergyCondition({ prevention_and_equipment: null })],
      }),
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            prevention_status: "not_needed",
            prevention_and_equipment: null,
            na_reasons: {},
          }),
        ],
      }),
      publishReadyFile({
        conditions: [completeAllergyCondition({ event_recognition_signs: null })],
      }),
      publishReadyFile({
        conditions: [
          completeOtherCondition({
            event_recognition_status: "not_applicable",
            event_recognition_signs: null,
            na_reasons: {},
          }),
        ],
      }),
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            event_recognition_status: "not_applicable",
            event_recognition_signs: null,
          }),
        ],
      }),
      publishReadyFile({
        conditions: [completeAllergyCondition({ symptom_instructions: null })],
      }),
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            symptom_instructions_origin: "מסמך",
            action_instructions_source_kind: "from_document",
            action_instructions_source_at: "2026-01-01",
          }),
        ],
      }),
      publishReadyFile({
        conditions: [
          completeOtherCondition({
            action_instructions_status: "not_applicable",
            symptom_instructions: null,
            na_reasons: {},
          }),
        ],
      }),
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            action_instructions_status: "not_applicable",
            symptom_instructions: null,
          }),
        ],
      }),
      publishReadyFile({
        conditions: [completeAllergyCondition({ equipment_needed: "not_provided" })],
      }),
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            equipment_needed: "yes",
            brings_own_equipment: "not_provided",
            equipment_description: null,
            equipment_availability_checker: null,
          }),
        ],
      }),
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            equipment_needed: "not_applicable",
            na_reasons: {},
          }),
        ],
      }),
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            school_aide: "yes",
            activity_support_needed: "not_provided",
          }),
        ],
      }),
      publishReadyFile({
        conditions: [
          completeAllergyCondition({
            activity_support_needed: "yes",
            activity_support_notes: null,
          }),
        ],
      }),
    ];

    for (const file of cases) {
      for (const c of computePublishBlockers(file).map((b) => b.code)) {
        seen.add(c);
      }
    }

    const missing = ALL_BLOCKING_CODES.filter((c) => !seen.has(c));
    expect(missing, `missing catalog codes: ${missing.join(", ")}`).toEqual([]);
  });
});
