import { describe, expect, it } from "vitest";
import { encodeRawAnswerKey } from "@/lib/medical/import/columnKeys";
import { ORIGINAL_QUESTIONNAIRE_HEADERS } from "@/lib/medical/import/fields";
import { autoMapColumns, applyMapping } from "@/lib/medical/import/mapping";
import {
  buildConditionsFromMapped,
  buildContactsFromMapped,
  extractEmergencyPhoneDrafts,
  interpretConsentShareStatus,
  isCallRequested,
  parseYesNoNotProvided,
} from "@/lib/medical/import/normalizeAnswers";
import { parseWorkbookBuffer } from "@/lib/medical/import/parseWorkbook";
import { buildImportPreview } from "@/lib/medical/import/preview";
import {
  MEDICAL_IMPORT_DEMO_HEADERS,
  buildSyntheticMedicalImportWorkbook,
} from "@/lib/medical/import/syntheticDemoFile";
import { groupParentRawAnswers } from "@/lib/medical/parentAnswersDisplay";

describe("full original questionnaire import", () => {
  it("keeps every original header and does not overwrite duplicate/empty columns", () => {
    const buffer = buildSyntheticMedicalImportWorkbook();
    const parsed = parseWorkbookBuffer(buffer, "full.xlsx");
    const sheet = parsed.sheets[0];
    expect(sheet.columns.length).toBe(MEDICAL_IMPORT_DEMO_HEADERS.length);

    // Exact original headers present (first 34)
    for (let i = 0; i < ORIGINAL_QUESTIONNAIRE_HEADERS.length; i++) {
      expect(sheet.columns[i].header_raw).toBe(ORIGINAL_QUESTIONNAIRE_HEADERS[i]);
      expect(sheet.columns[i].column_id).toBe(`c${i}`);
    }

    // Duplicate notes headers → distinct column_ids and distinct raw keys
    const notesCols = sheet.columns.filter(
      (c) => c.header_raw === "הערות/הוספות/משהו שחשוב שנדע.",
    );
    expect(notesCols.length).toBe(2);
    expect(notesCols[0].column_id).not.toBe(notesCols[1].column_id);

    const firstData = sheet.rows[0];
    const k0 = encodeRawAnswerKey(notesCols[0].index, notesCols[0].header_raw);
    const k1 = encodeRawAnswerKey(notesCols[1].index, notesCols[1].header_raw);
    expect(firstData[k0]).toBe("הערה ראשונה");
    expect(firstData[k1]).toBe("הערה בעמודה הכפולה");

    // Empty header column kept with stable id
    const emptyCol = sheet.columns.find((c) => c.header_raw === "");
    expect(emptyCol).toBeTruthy();
    expect(emptyCol!.header_display).toContain("ללא כותרת");
  });

  it("auto-maps allergy and other paths to separate fields (no mixing)", () => {
    const buffer = buildSyntheticMedicalImportWorkbook();
    const sheet = parseWorkbookBuffer(buffer, "full.xlsx").sheets[0];
    const mapping = autoMapColumns(sheet.columns);

    expect(mapping.c11).toBe("allergy_life_threatening");
    expect(mapping.c21).toBe("other_life_threatening");
    expect(mapping.c16).toBe("allergy_equipment_needed");
    expect(mapping.c25).toBe("other_equipment_needed");
    expect(mapping.c17).toBe("allergy_brings_equipment");
    expect(mapping.c26).toBe("other_brings_equipment");
    expect(mapping.c13).toBe("allergy_past_reactions");
    expect(mapping.c23).toBe("other_past_reactions");
    expect(mapping.c18).toBe("allergy_recognizes_symptoms");
    expect(mapping.c27).toBe("other_recognizes_symptoms");

    // Both-paths row
    const both = sheet.rows.find((r) =>
      Object.values(r).includes("עדי"),
    )!;
    const { mapped, raw_answers } = applyMapping(both, mapping);
    expect(Object.keys(raw_answers).length).toBe(sheet.columns.length);

    const conditions = buildConditionsFromMapped(mapped);
    expect(conditions).toHaveLength(2);
    const allergy = conditions.find((c) => c.condition_kind === "allergy")!;
    const other = conditions.find((c) => c.condition_kind === "other_sensitivity")!;
    expect(allergy.life_threatening).toBe("no");
    expect(other.life_threatening).toBe("no");
    expect(allergy.brings_own_equipment).toBe("yes");
    expect(other.brings_own_equipment).toBe("no");
    expect(allergy.exposure_modes).toContain("אכילה");
    expect(other.triggers_raw).toContain("חלב");
  });

  it("keeps allergy vs other field values separate across derived → snapshot → sheet", async () => {
    const { buildStaffCardSnapshot } = await import("@/lib/medical/staffCard");
    const { staffCardSnapshotToSheetData } = await import(
      "@/components/medical/MedicalPreparationSheet"
    );

    const buffer = buildSyntheticMedicalImportWorkbook();
    const sheet = parseWorkbookBuffer(buffer, "full.xlsx").sheets[0];
    const mapping = autoMapColumns(sheet.columns);
    const both = sheet.rows.find((r) => Object.values(r).includes("עדי"))!;
    const { mapped } = applyMapping(both, mapping);

    // Source (exact questionnaire answers for עדי)
    expect(mapped.allergy_triggers).toBe("שומשום");
    expect(mapped.allergy_exposure_mode).toBe("אכילה");
    expect(mapped.allergy_past_reactions).toBe("פריחה");
    expect(mapped.allergy_school_aide).toBe("לא");
    expect(mapped.allergy_recognizes_symptoms).toBe("כן");
    expect(mapped.allergy_allowed_bring_to_branch).toBe("לא");
    expect(mapped.other_sensitivity_description).toBe("רגישות לחלב");
    expect(mapped.other_avoid).toBe("מוצרי חלב");
    expect(mapped.other_past_reactions).toBe("כאבי בטן");
    expect(mapped.other_school_aide).toBe("לא");
    expect(mapped.other_recognizes_symptoms).toBe("כן");
    expect(mapped.notes_raw).toBe("שני מסלולים מדווחים");

    const conditions = buildConditionsFromMapped(mapped);
    const allergy = conditions.find((c) => c.condition_kind === "allergy")!;
    const other = conditions.find((c) => c.condition_kind === "other_sensitivity")!;

    // Derived DB-shaped values — no conflation
    expect(allergy.triggers_raw).toBe("שומשום");
    expect(allergy.exposure_modes).toBe("אכילה");
    expect(allergy.past_events_background).toBe("פריחה");
    expect(allergy.school_aide).toBe("no");
    expect(allergy.recognizes_symptoms).toBe("yes");
    expect(allergy.notes_raw).toBe("שני מסלולים מדווחים");
    expect(allergy.prevention_and_equipment).toContain("טיוטה לבדיקה");
    expect(allergy.prevention_and_equipment).toContain("מקור הורה");
    expect(allergy.prevention_and_equipment).toContain("הימנעות מ«שומשום»");
    expect(allergy.prevention_and_equipment).toContain("מותר להביא לסניף (נוסח הורה): לא");
    expect(allergy.prevention_and_equipment).toContain("ציוד (נוסח הורה): כן");
    expect(allergy.prevention_and_equipment).toContain("זיהוי תסמינים");
    expect(allergy.prevention_and_equipment).not.toMatch(/סייעת/);
    expect(allergy.prevention_and_equipment).not.toMatch(/אבחון/);
    expect(allergy.completion_basis).toContain("טיוטה אוטומטית");
    expect(allergy.section_field_origins?.exposure_modes).toBe("import_draft");

    expect(other.triggers_raw).toBe("מוצרי חלב");
    expect(other.exposure_modes).toBeNull(); // avoid ≠ exposure
    expect(other.past_events_background).toBe("כאבי בטן");
    expect(other.school_aide).toBe("no");
    expect(other.recognizes_symptoms).toBe("yes");
    expect(other.prevention_and_equipment).toContain("טיוטה לבדיקה");
    expect(other.prevention_and_equipment).toContain("מקור הורה");
    expect(other.prevention_and_equipment).toContain("להיזהר מ«מוצרי חלב»");
    expect(other.prevention_and_equipment).toContain("ציוד (נוסח הורה): לא");
    expect(other.prevention_and_equipment).toContain("זיהוי מצוקה");
    expect(other.prevention_and_equipment).not.toMatch(/סייעת/);
    expect(other.section_field_origins?.exposure_modes).toBe("empty");

    const snapshot = buildStaffCardSnapshot({
      youth_id: "test",
      first_name: "עדי",
      last_name: "שמש (סינתטי־שאלון־מלא)",
      identity_number: "900000003",
      share_status: "needs_review",
      freshness_status: "unknown",
      freshness_verified_at: null,
      draft_revision: 1,
      affiliations: [
        {
          department: "בת מלך",
          branch_raw: "לוד",
          branch_key: "lod",
          grade: "ו׳",
          is_active: true,
        },
      ],
      reports: [],
      conditions,
      contacts: [],
      flags: [],
      tasks: [],
      call_notes: [],
      documents: [],
    } as never);

    const allergySnap = snapshot.conditions.find((c) => c.condition_kind === "allergy")!;
    const otherSnap = snapshot.conditions.find((c) => c.condition_kind === "other_sensitivity")!;
    expect(allergySnap.triggers_raw).toBe("שומשום");
    expect(allergySnap.exposure_modes).toBe("אכילה");
    expect(allergySnap.past_events_background).toBe("פריחה");
    expect(otherSnap.triggers_raw).toBe("מוצרי חלב");
    expect(otherSnap.exposure_modes).toBeNull();
    expect(otherSnap.past_events_background).toBe("כאבי בטן");

    const sheetData = staffCardSnapshotToSheetData({
      snapshot,
      approvedAt: "2025-01-20T00:00:00.000Z",
      versionId: "1",
      mode: "draft",
    });
    expect(sheetData.sensitivities).toHaveLength(2);
    const allergySheet = sheetData.sensitivities[0];
    const otherSheet = sheetData.sensitivities[1];
    expect(allergySheet.exposureModes).toBe("אכילה");
    expect(allergySheet.pastEventsBackground).toBe("פריחה");
    expect(allergySheet.preventionAndEquipment).toContain("טיוטה לבדיקה");
    expect(allergySheet.preventionAndEquipment).toContain("ציוד (נוסח הורה): כן");
    expect(allergySheet.preventionAndEquipment).not.toContain("נדרש ציוד רפואי");
    expect(otherSheet.exposureModes).toBeNull();
    expect(otherSheet.pastEventsBackground).toBe("כאבי בטן");
    expect(otherSheet.preventionAndEquipment).toContain("להיזהר מ«מוצרי חלב»");
    expect(otherSheet.preventionAndEquipment).toContain("ציוד (נוסח הורה): לא");
    expect(otherSheet.preventionAndEquipment).not.toContain("לא נמסר מידע על ציוד");
    // Sheet must never fall back allergen/avoid into exposure
    expect(otherSheet.exposureModes).not.toBe("מוצרי חלב");
  });

  it("sheet distinguishes explicit no equipment vs not_provided when no parent wording", async () => {
    const { staffCardSnapshotToSheetData } = await import(
      "@/components/medical/MedicalPreparationSheet"
    );
    const base = {
      first_name: "בדיקה",
      last_name: "ציוד",
      department: "בת מלך",
      branch_raw: "לוד",
      grade: "ו׳",
      freshness_status: "not_verified" as const,
      share_status: "needs_review" as const,
      emergency_contacts: [],
    };
    const noEquip = staffCardSnapshotToSheetData({
      snapshot: {
        ...base,
        conditions: [
          {
            condition_kind: "allergy",
            description_raw: "אלרגיה",
            triggers_raw: "x",
            life_threatening: "no",
            equipment_needed: "no",
            brings_own_equipment: "not_provided",
            prevention_and_equipment: null,
          },
        ],
      },
      approvedAt: "2025-01-01T00:00:00.000Z",
      versionId: "1",
      mode: "draft",
    });
    expect(noEquip.sensitivities[0].preventionAndEquipment).toContain("לא נדרש ציוד");
    expect(noEquip.sensitivities[0].preventionAndEquipment).toContain("לא נמסר אם מביאה ציוד אישי");

    const missingEquip = staffCardSnapshotToSheetData({
      snapshot: {
        ...base,
        conditions: [
          {
            condition_kind: "allergy",
            description_raw: "אלרגיה",
            triggers_raw: "x",
            life_threatening: "no",
            equipment_needed: "not_provided",
            brings_own_equipment: "not_provided",
            prevention_and_equipment: null,
          },
        ],
      },
      approvedAt: "2025-01-01T00:00:00.000Z",
      versionId: "1",
      mode: "draft",
    });
    expect(missingEquip.sensitivities[0].preventionAndEquipment).toContain("לא נמסר מידע על ציוד");
    expect(missingEquip.sensitivities[0].preventionAndEquipment).not.toContain("לא נדרש ציוד");
  });

  it("preserves original equipment wording and distinguishes no vs not_provided", () => {
    const buffer = buildSyntheticMedicalImportWorkbook();
    const sheet = parseWorkbookBuffer(buffer, "full.xlsx").sheets[0];
    const mapping = autoMapColumns(sheet.columns);

    const shira = sheet.rows.find((r) => Object.values(r).includes("שירה"))!;
    const shiraMapped = applyMapping(shira, mapping).mapped;
    const shiraAllergy = buildConditionsFromMapped(shiraMapped).find(
      (c) => c.condition_kind === "allergy",
    )!;
    expect(shiraAllergy.equipment_needed).toBe("yes");
    expect(shiraAllergy.brings_own_equipment).toBe("not_provided"); // empty ≠ לא
    expect(shiraAllergy.prevention_and_equipment).toContain("ציוד (נוסח הורה): כן — אפיפן 0.3");

    const hadas = sheet.rows.find((r) => Object.values(r).includes("הדס"))!;
    const hadasMapped = applyMapping(hadas, mapping).mapped;
    const hadasOther = buildConditionsFromMapped(hadasMapped).find(
      (c) => c.condition_kind === "other_sensitivity",
    )!;
    expect(hadasOther.equipment_needed).toBe("yes");
    expect(hadasOther.prevention_and_equipment).toContain("ציוד (נוסח הורה): כן — משאף");
  });

  it("treats empty as not_provided and preserves explicit לא", () => {
    expect(parseYesNoNotProvided("")).toBe("not_provided");
    expect(parseYesNoNotProvided("לא")).toBe("no");
  });

  it("extracts emergency phones as draft contacts without inventing names/relations", () => {
    const contacts = extractEmergencyPhoneDrafts("050-1112233, 052-4445566, סבתא בערב");
    expect(contacts.length).toBeGreaterThanOrEqual(2);
    for (const c of contacts) {
      expect(c.name).toBeNull();
      expect(c.relation).toBeNull();
      expect(c.needs_review).toBe(true);
    }
    expect(interpretConsentShareStatus("מאשרת שיתוף")).toBe("needs_review");
    expect(interpretConsentShareStatus("")).toBe("unclear");
  });

  it("creates call follow-up once per content; re-import skips duplicates", async () => {
    const buffer = buildSyntheticMedicalImportWorkbook();
    const sheet = parseWorkbookBuffer(buffer, "full.xlsx").sheets[0];
    const mapping = autoMapColumns(sheet.columns);

    const first = await buildImportPreview({
      rows: sheet.rows,
      mapping,
      department: "בת מלך",
      period_label: "תשפ״ו",
      source_label: "synthetic_full_questionnaire",
      existingYouth: [],
      existingReports: [],
    });

    const callRows = first.rows.filter(
      (r) => r.prepared_file?.tasks?.some((t) => t.title.includes("שיחה")),
    );
    expect(callRows.length).toBeGreaterThanOrEqual(1);
    expect(isCallRequested(
      applyMapping(
        sheet.rows.find((r) => Object.values(r).includes("שירה"))!,
        mapping,
      ).mapped,
    )).toBe(true);

    const existingReports = first.rows
      .filter((r) => r.status !== "duplicate" && r.status !== "invalid")
      .map((r) => ({
        id: r.prepared_report!.id,
        youth_id: r.prepared_report!.youth_id,
        identity_number: r.identity_number,
        parent_filled_at: r.parent_filled_at,
        source_label: "synthetic_full_questionnaire",
        content_hash: r.content_hash,
      }));

    const second = await buildImportPreview({
      rows: sheet.rows,
      mapping,
      department: "בת מלך",
      period_label: "תשפ״ו",
      source_label: "synthetic_full_questionnaire",
      existingYouth: [],
      existingReports,
    });

    expect(second.counts.duplicate).toBe(second.counts.total);
    expect(second.rows.every((r) => !r.prepared_file)).toBe(true);
  });

  it("groups all raw answers for display including stable-id keys", () => {
    const buffer = buildSyntheticMedicalImportWorkbook();
    const sheet = parseWorkbookBuffer(buffer, "full.xlsx").sheets[0];
    const mapping = autoMapColumns(sheet.columns);
    const row = sheet.rows.find((r) => Object.values(r).includes("שירה"))!;
    const { raw_answers, mapped } = applyMapping(row, mapping);
    const groups = groupParentRawAnswers(raw_answers, { consentRaw: mapped.consent_raw });
    const flat = groups.flatMap((g) => g.entries);
    expect(flat.length).toBe(Object.keys(raw_answers).length);
    // Empty bring-equipment cell still shown
    expect(flat.some((e) => e.wasEmpty && e.question.includes("מביאה בעצמה"))).toBe(true);
  });

  it("buildContactsFromMapped returns drafts for free-text emergency field", () => {
    const contacts = buildContactsFromMapped({
      emergency_phones_raw: "0501112233 וגם 0524445566",
    });
    expect(contacts.length).toBeGreaterThanOrEqual(2);
  });
});
