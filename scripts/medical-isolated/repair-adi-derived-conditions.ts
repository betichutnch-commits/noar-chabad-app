/**
 * Repair derived medical_conditions for עדי שמש (synthetic full questionnaire)
 * from unmodified parent raw_answers — only rows with updated_by IS NULL.
 *
 * Does NOT rewrite medical_parent_reports / raw_answers.
 * Does NOT touch human-edited conditions (updated_by set) or approved snapshots.
 *
 * Usage:
 *   npx tsx --env-file=.env.local scripts/medical-isolated/repair-adi-derived-conditions.ts
 *   npx tsx --env-file=.env.local scripts/medical-isolated/repair-adi-derived-conditions.ts --apply
 */
import { createClient } from "@supabase/supabase-js";
import {
  decodeRawAnswerKey,
  type ParsedImportColumn,
} from "@/lib/medical/import/columnKeys";
import { autoMapColumns, applyMapping } from "@/lib/medical/import/mapping";
import { buildConditionsFromMapped } from "@/lib/medical/import/normalizeAnswers";
import type { MedicalCondition } from "@/lib/medical/types";
import { buildStaffCardSnapshot } from "@/lib/medical/staffCard";
import { staffCardSnapshotToSheetData } from "@/components/medical/MedicalPreparationSheet";

const YOUTH_ID = process.env.ADI_YOUTH_ID || "9357265b-0521-4662-a84f-ceb87edc4dcb";
const APPLY = process.argv.includes("--apply");

function columnsFromRawAnswers(raw: Record<string, string>): ParsedImportColumn[] {
  const cols: ParsedImportColumn[] = [];
  for (const key of Object.keys(raw)) {
    const d = decodeRawAnswerKey(key);
    if (d.column_id != null && d.index != null) {
      cols.push({
        index: d.index,
        column_id: d.column_id,
        header_raw: d.header,
        header_display: d.header.trim() || `עמודה ${d.index + 1}`,
      });
    }
  }
  return cols.sort((a, b) => a.index - b.index);
}

type CompareRow = {
  path: string;
  field: string;
  source: string;
  db_before: string;
  expected_derived: string;
  sheet_after: string;
};

function cell(v: unknown): string {
  if (v === null || v === undefined || v === "") return "∅ (חסר)";
  return String(v);
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase env");

  const admin = createClient(url, key, { auth: { persistSession: false } });

  const { data: youth, error: yErr } = await admin
    .from("youth_participants")
    .select("id, first_name, last_name, identity_number")
    .eq("id", YOUTH_ID)
    .single();
  if (yErr || !youth) throw yErr || new Error("youth not found");

  const { data: reports, error: rErr } = await admin
    .from("medical_parent_reports")
    .select("id, raw_answers, source_label, parent_filled_at, filler_name")
    .eq("youth_id", YOUTH_ID)
    .order("parent_filled_at", { ascending: false });
  if (rErr) throw rErr;
  const report = reports?.[0];
  if (!report?.raw_answers) throw new Error("no parent report / raw_answers");

  const raw = report.raw_answers as Record<string, string>;
  // Source answers stay untouched — rebuild mapping from keys only.
  const columns = columnsFromRawAnswers(raw);
  const mapping = autoMapColumns(columns);
  const { mapped } = applyMapping(raw, mapping);
  const expected = buildConditionsFromMapped(mapped);
  if (expected.length !== 2) {
    throw new Error(`expected 2 conditions from source, got ${expected.length}`);
  }

  const { data: conds, error: cErr } = await admin
    .from("medical_conditions")
    .select("*")
    .eq("youth_id", YOUTH_ID);
  if (cErr) throw cErr;

  const { data: approved } = await admin
    .from("medical_approved_versions")
    .select("id, version_number, approved_at")
    .eq("youth_id", YOUTH_ID);

  console.log(`Youth: ${youth.first_name} ${youth.last_name} (${youth.id})`);
  console.log(`Report: ${report.id} source=${report.source_label}`);
  console.log(`Approved versions: ${(approved || []).length} (snapshots not rewritten)`);
  console.log(`Mode: ${APPLY ? "APPLY" : "DRY-RUN (pass --apply to write)"}`);
  console.log("");

  const sourceByKind: Record<string, Record<string, string>> = {
    allergy: {
      triggers: mapped.allergy_triggers || "",
      exposure: mapped.allergy_exposure_mode || "",
      past: mapped.allergy_past_reactions || "",
      life: mapped.allergy_life_threatening || "",
      equipment: mapped.allergy_equipment_needed || "",
      brings: mapped.allergy_brings_equipment || "",
      school_aide: mapped.allergy_school_aide || "",
      recognizes: mapped.allergy_recognizes_symptoms || "",
      allow_bring: mapped.allergy_allowed_bring_to_branch || "",
      notes: mapped.notes_raw || "",
    },
    other_sensitivity: {
      description: mapped.other_sensitivity_description || "",
      avoid: mapped.other_avoid || "",
      past: mapped.other_past_reactions || "",
      life: mapped.other_life_threatening || "",
      equipment: mapped.other_equipment_needed || "",
      brings: mapped.other_brings_equipment || "",
      school_aide: mapped.other_school_aide || "",
      recognizes: mapped.other_recognizes_symptoms || "",
      exposure: "", // no exposure question on other path
    },
  };

  const compare: CompareRow[] = [];
  const repaired: MedicalCondition[] = [];

  for (const exp of expected) {
    const db = (conds || []).find((c) => c.condition_kind === exp.condition_kind);
    if (!db) throw new Error(`missing DB condition for ${exp.condition_kind}`);
    if (db.updated_by) {
      console.log(
        `SKIP ${exp.condition_kind} id=${db.id} — updated_by=${db.updated_by} (human edit preserved)`,
      );
      repaired.push({
        id: db.id,
        condition_kind: db.condition_kind,
        description_raw: db.description_raw,
        triggers_raw: db.triggers_raw,
        life_threatening: db.life_threatening,
        equipment_needed: db.equipment_needed,
        brings_own_equipment: db.brings_own_equipment,
        school_aide: db.school_aide,
        recognizes_symptoms: db.recognizes_symptoms,
        notes_raw: db.notes_raw,
        provenance: db.provenance,
        risk_determination_source: db.risk_determination_source,
        exposure_modes: db.exposure_modes,
        past_events_background: db.past_events_background,
        prevention_and_equipment: db.prevention_and_equipment,
        symptom_instructions: db.symptom_instructions,
        symptom_instructions_origin: db.symptom_instructions_origin,
      });
      continue;
    }

    const patch = {
      description_raw: exp.description_raw,
      triggers_raw: exp.triggers_raw ?? null,
      exposure_raw: exp.exposure_modes ?? null,
      past_reactions_raw: exp.past_events_background ?? null,
      exposure_modes: exp.exposure_modes ?? null,
      past_events_background: exp.past_events_background ?? null,
      prevention_and_equipment: exp.prevention_and_equipment ?? null,
      life_threatening: exp.life_threatening,
      equipment_needed: exp.equipment_needed,
      brings_own_equipment: exp.brings_own_equipment,
      school_aide: exp.school_aide ?? "not_provided",
      recognizes_symptoms: exp.recognizes_symptoms ?? "not_provided",
      notes_raw: exp.notes_raw ?? null,
      risk_determination_source: exp.risk_determination_source ?? null,
      completion_basis: exp.completion_basis ?? null,
      // leave updated_by null — still treated as system-derived
    };

    const src = sourceByKind[exp.condition_kind];
    const fields: Array<[string, string, unknown, unknown]> = [
      ["triggers_raw / חומר או ממה להיזהר", src.triggers || src.avoid || "", db.triggers_raw, patch.triggers_raw],
      ["exposure_modes / אופן חשיפה", src.exposure || "∅ (אין בשאלון)", db.exposure_modes, patch.exposure_modes],
      ["past_events_background / תגובות בעבר", src.past, db.past_events_background, patch.past_events_background],
      ["prevention_and_equipment", "נגזר (בלי כן/לא של סייעת/זיהוי)", db.prevention_and_equipment, patch.prevention_and_equipment],
      ["life_threatening", src.life, db.life_threatening, patch.life_threatening],
      ["equipment_needed", src.equipment, db.equipment_needed, patch.equipment_needed],
      ["brings_own_equipment", src.brings, db.brings_own_equipment, patch.brings_own_equipment],
      ["school_aide", src.school_aide, db.school_aide, patch.school_aide],
      ["recognizes_symptoms", src.recognizes, db.recognizes_symptoms, patch.recognizes_symptoms],
      ["notes_raw", src.notes || "∅", db.notes_raw, patch.notes_raw],
    ];

    for (const [field, source, before, after] of fields) {
      compare.push({
        path: exp.condition_kind,
        field,
        source: cell(source),
        db_before: cell(before),
        expected_derived: cell(after),
        sheet_after: "", // filled after sheet build
      });
    }

    if (APPLY) {
      const { error: uErr } = await admin
        .from("medical_conditions")
        .update(patch)
        .eq("id", db.id)
        .eq("youth_id", YOUTH_ID)
        .is("updated_by", null);
      if (uErr) throw uErr;
      console.log(`UPDATED ${exp.condition_kind} ${db.id}`);
    } else {
      console.log(`WOULD UPDATE ${exp.condition_kind} ${db.id}`);
    }

    repaired.push({
      id: db.id,
      condition_kind: exp.condition_kind,
      description_raw: patch.description_raw,
      triggers_raw: patch.triggers_raw,
      life_threatening: patch.life_threatening as MedicalCondition["life_threatening"],
      equipment_needed: patch.equipment_needed as MedicalCondition["equipment_needed"],
      brings_own_equipment: patch.brings_own_equipment as MedicalCondition["brings_own_equipment"],
      school_aide: patch.school_aide as MedicalCondition["school_aide"],
      recognizes_symptoms: patch.recognizes_symptoms as MedicalCondition["recognizes_symptoms"],
      notes_raw: patch.notes_raw,
      provenance: "parent_said",
      risk_determination_source: patch.risk_determination_source,
      exposure_modes: patch.exposure_modes,
      past_events_background: patch.past_events_background,
      prevention_and_equipment: patch.prevention_and_equipment,
      symptom_instructions: null,
      symptom_instructions_origin: null,
      completion_basis: patch.completion_basis,
    });
  }

  // Build step-3 / PDF projection from repaired derived state (no approved overwrite).
  const fakeFile = {
    youth_id: YOUTH_ID,
    first_name: youth.first_name,
    last_name: youth.last_name,
    identity_number: youth.identity_number,
    share_status: "needs_review" as const,
    freshness_status: "unknown" as const,
    freshness_verified_at: null,
    draft_revision: 1,
    affiliations: [{ department: "בת מלך", branch_raw: "לוד", branch_key: "lod", grade: "ו׳", is_active: true }],
    reports: [],
    conditions: repaired,
    contacts: [],
    flags: [],
    tasks: [],
    call_notes: [],
    documents: [],
  };
  // Minimal cast — only snapshot fields matter here
  const snapshot = buildStaffCardSnapshot(fakeFile as never);
  const sheet = staffCardSnapshotToSheetData({
    snapshot,
    approvedAt: new Date().toISOString(),
    mode: "draft",
    versionId: "repair-preview",
  });

  for (const row of compare) {
    const sens = sheet.sensitivities.find((s) =>
      row.path === "allergy"
        ? s.title.includes("אלרגיה") || s.title.includes("שומשום")
        : s.title.includes("רגישות") || s.title.includes("חלב"),
    );
    if (!sens) {
      row.sheet_after = "∅";
      continue;
    }
    if (row.field.startsWith("exposure_modes")) row.sheet_after = cell(sens.exposureModes);
    else if (row.field.startsWith("past_events")) row.sheet_after = cell(sens.pastEventsBackground);
    else if (row.field.startsWith("prevention")) row.sheet_after = cell(sens.preventionAndEquipment);
    else if (row.field.startsWith("triggers")) row.sheet_after = cell(sens.title);
    else if (row.field.startsWith("life_threatening")) row.sheet_after = cell(sens.severityLabel);
    else if (row.field.startsWith("school_aide") || row.field.startsWith("recognizes") || row.field.startsWith("notes")) {
      row.sheet_after = "לא במסמך צוות (נשאר לבודק בצעד 2)";
    } else {
      row.sheet_after = "(ב־snapshot/תצוגה דרך שדות מצב)";
    }
  }

  console.log("\n## Comparison table\n");
  console.log("| מסלול | שדה | ערך מקור | DB לפני | נגזר מתוקן | תצוגה/גיליון אחרי |");
  console.log("|---|---|---|---|---|---|");
  for (const r of compare) {
    console.log(
      `| ${r.path} | ${r.field} | ${r.source.replace(/\|/g, "/")} | ${r.db_before.replace(/\|/g, "/")} | ${r.expected_derived.replace(/\|/g, "/")} | ${r.sheet_after.replace(/\|/g, "/")} |`,
    );
  }

  // Sanity: other path must not put avoid into exposure
  const otherSnap = snapshot.conditions.find((c) => c.condition_kind === "other_sensitivity");
  if (otherSnap?.exposure_modes) {
    throw new Error(`other_sensitivity exposure_modes must stay empty, got: ${otherSnap.exposure_modes}`);
  }
  const allergySnap = snapshot.conditions.find((c) => c.condition_kind === "allergy");
  if (allergySnap?.exposure_modes !== "אכילה") {
    throw new Error(`allergy exposure_modes expected אכילה, got: ${allergySnap?.exposure_modes}`);
  }
  if (allergySnap?.triggers_raw !== "שומשום") {
    throw new Error(`allergy triggers expected שומשום, got: ${allergySnap?.triggers_raw}`);
  }

  console.log(`\nCase link: /medical/youth/${YOUTH_ID}`);
  if (!APPLY) console.log("\nNo DB writes. Re-run with --apply to persist derived repairs.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
