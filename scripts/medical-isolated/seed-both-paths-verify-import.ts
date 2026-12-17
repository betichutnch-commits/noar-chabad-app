/**
 * Seeds ONE new synthetic both-paths youth (never touches עדי / existing reports)
 * and asserts derived condition fields for new-import path.
 *
 * Usage:
 *   npx tsx --env-file=.env.local scripts/medical-isolated/seed-both-paths-verify-import.ts
 */
import { createClient } from "@supabase/supabase-js";
import {
  buildParsedColumns,
  encodeRawAnswerKey,
} from "@/lib/medical/import/columnKeys";
import { ORIGINAL_QUESTIONNAIRE_HEADERS } from "@/lib/medical/import/fields";
import { autoMapColumns, applyMapping } from "@/lib/medical/import/mapping";
import {
  buildConditionsFromMapped,
  DERIVED_DRAFT_MARKER,
} from "@/lib/medical/import/normalizeAnswers";
import { normalizeBranchKey } from "@/lib/medical/normalize";

const SOURCE = "synthetic_both_paths_verify";
const IDENTITY = "900000113";
const FIRST = "נועה";
const LAST = "ברקאי (סינתטי־שני־מסלולים־אימות)";

function buildBothPathsRawAnswers(): Record<string, string> {
  const headers = [...ORIGINAL_QUESTIONNAIRE_HEADERS];
  const values: Record<string, string> = {};
  const set = (header: string, value: string) => {
    const idx = headers.indexOf(header as (typeof headers)[number]);
    if (idx < 0) throw new Error(`missing header: ${header}`);
    values[encodeRawAnswerKey(idx, headers[idx])] = value;
  };

  for (let i = 0; i < headers.length; i++) {
    values[encodeRawAnswerKey(i, headers[i])] = "";
  }

  set("ת.ז של הילדה", IDENTITY);
  set("חותמת זמן", "2026-03-15");
  set("שם ההורה הממלא ", "הורה אימות");
  set("מספר טלפון נייד", "0501111222");
  set(
    "פרטי רגישות רפואית ואלרגיה חוסים תחת 'חיסיון רפואי'. אנא ציינו שאתם מאשרים לנו ליידע את המרכזת והמדריכה של בתכם אודות הרגישות הרפואית של בתכם ודרכי ההתמודדות עמה.",
    "מאשרת שיתוף עם הצוות",
  );
  set("שם פרטי של הילדה", FIRST);
  set("שם משפחה של הילדה", LAST);
  set("סניף ", "ראשון לציון");
  set("כיתה", "ט׳");
  set('"האם תרצה להזין פרטים גם על רגישות/אלרגיה (בהתאם)?"', "כן");
  set("לאיזה מוצרים/חומרים יש לבתכם אלרגיה?", "קיווי");
  set("האם האלרגיה ברמה מסכנת חיים?", "כן");
  set("באיזה אופן האלרגיה? ", "אכילה ומגע");
  set("איזה תגובות היו לאלרגיה בעבר?", "שלפוחיות");
  set("האם בבית הספר יש לבתכם סייעת צמודה בשל האלרגיה?", "כן");
  set("מותר להביא לסניף את החומר/המוצר שבתכם אלרגית אליו?", "לא");
  set(
    "האם בתכם נדרשת להסתובב עם מזרק בשל האלרגיה? (או ציוד רפואי אחר, נא לפרט)",
    "כן — אפיפן ג׳וניור",
  );
  set("האם בתכם מביאה בעצמה את הציוד הדרוש לטיפול באלרגיה?", "כן");
  set("האם בתכם יודעת לזהות שמתחילות לה תסמינים של אלרגיה?", "כן");
  set("האם להזין פרטים גם על רגישות רפואית נוספת?", "כן");
  set("מהי הרגישות הבריאותית של בתכם?", "מיגרנה");
  set("האם הרגישות היא ברמה שמסכנת חיים?", "לא");
  set("ממה יש צורך להיזהר?", "אור חזק ומאמץ");
  set("איזה תגובות היו לרגישות זו בעבר?", "כאבי ראש חזקים");
  set("האם בבית הספר יש לבתכם סייעת צמודה בשל הרגישות?", "לא");
  set("האם בתכם נדרשת להסתובב עם מזרק או מכשיר עזר רפואי בשל הרגישות?", ""); // empty ≠ לא
  set("האם בתכם מביאה בעצמה את הציוד לטיפול ברגישות?", "");
  set("האם בתכם יודעת לזהות שמתחילה לה מצוקה בריאותית חלילה? ", "כן");
  set("האם תרצה להזין פרטים גם על אלרגיה?", "כן");
  set("כתבו 3 מספרי טלפון זמינים למצב חרום", "050-3334455 · 052-6667788 · 054-1112233");
  set("היית רוצה לשוחח עם המדריכה/מרכזת של בתכם?", "לא");
  set("הערות/הוספות/משהו שחשוב שנדע.", "אימות ייבוא חדש — שני מסלולים");
  set("האם יש לבתכם אלרגיה?", "כן");
  set("לבתכם יש", "בדיקת ייבוא");

  return values;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase env");
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const raw = buildBothPathsRawAnswers();
  const columns = buildParsedColumns([...ORIGINAL_QUESTIONNAIRE_HEADERS]);
  const mapping = autoMapColumns(columns);
  const { mapped } = applyMapping(raw, mapping);
  const expected = buildConditionsFromMapped(mapped);
  if (expected.length !== 2) throw new Error(`expected 2 conditions, got ${expected.length}`);

  const allergyExp = expected.find((c) => c.condition_kind === "allergy")!;
  const otherExp = expected.find((c) => c.condition_kind === "other_sensitivity")!;
  if (allergyExp.triggers_raw !== "קיווי") throw new Error("allergy triggers");
  if (allergyExp.exposure_modes !== "אכילה ומגע") throw new Error("allergy exposure");
  if (otherExp.exposure_modes !== null) throw new Error("other exposure must be null");
  if (otherExp.triggers_raw !== "אור חזק ומאמץ") throw new Error("other avoid→triggers");
  if (!allergyExp.prevention_and_equipment?.includes("ציוד (נוסח הורה): כן — אפיפן ג׳וניור")) {
    throw new Error("allergy must keep original equipment wording");
  }
  if (otherExp.equipment_needed !== "not_provided") {
    throw new Error("empty other equipment must be not_provided, not no");
  }
  if (!allergyExp.prevention_and_equipment?.includes(DERIVED_DRAFT_MARKER)) {
    throw new Error("derived prevention must be draft-marked");
  }

  // Idempotent: remove previous verify youth by identity if present (source reports of this SOURCE only).
  const { data: existingYouth } = await admin
    .from("youth_participants")
    .select("id")
    .eq("identity_number", IDENTITY)
    .maybeSingle();

  let youthId = existingYouth?.id as string | undefined;
  if (youthId) {
    await admin.from("medical_conditions").delete().eq("youth_id", youthId);
    await admin
      .from("medical_parent_reports")
      .delete()
      .eq("youth_id", youthId)
      .eq("source_label", SOURCE);
  } else {
    const { data: created, error } = await admin
      .from("youth_participants")
      .insert({
        identity_number: IDENTITY,
        first_name: FIRST,
        last_name: LAST,
        identity_match_status: "ok",
      })
      .select("id")
      .single();
    if (error || !created) throw new Error(error?.message || "youth insert failed");
    youthId = created.id;
  }

  await admin.from("youth_affiliations").update({ is_active: false }).eq("youth_id", youthId).eq("is_active", true);
  await admin.from("youth_affiliations").insert({
    youth_id: youthId,
    department: "בת מלך",
    branch_raw: "ראשון לציון",
    branch_key: normalizeBranchKey("ראשון לציון"),
    grade: "ט׳",
    period_label: "תשפ״ו-אימות-ייבוא",
    is_active: true,
  });

  const { data: batch, error: batchErr } = await admin
    .from("medical_import_batches")
    .insert({
      file_name: "both-paths-verify.xlsx",
      department: "בת מלך",
      period_label: "תשפ״ו-אימות-ייבוא",
      imported_by: null,
      stats: { verify: true },
    })
    .select("id")
    .single();
  if (batchErr || !batch) throw new Error(batchErr?.message || "batch failed");

  const contentHash = `verify-${IDENTITY}-${Date.now()}`;
  const { data: report, error: reportErr } = await admin
    .from("medical_parent_reports")
    .insert({
      youth_id: youthId,
      batch_id: batch.id,
      parent_filled_at: "2026-03-15T00:00:00.000Z",
      filler_name: "הורה אימות",
      filler_phone: "0501111222",
      consent_raw: "מאשרת שיתוף עם הצוות",
      consent_share_status: "needs_review",
      raw_answers: raw,
      normalized: {},
      source_label: SOURCE,
      content_hash: contentHash,
      identity_time_content_conflict: false,
    })
    .select("id")
    .single();
  if (reportErr || !report) throw new Error(reportErr?.message || "report insert failed");

  for (const condition of expected) {
    const { error } = await admin.from("medical_conditions").insert({
      youth_id: youthId,
      source_report_id: report.id,
      condition_kind: condition.condition_kind,
      description_raw: condition.description_raw,
      triggers_raw: condition.triggers_raw ?? null,
      exposure_raw: condition.exposure_modes ?? null,
      past_reactions_raw: condition.past_events_background ?? null,
      life_threatening: condition.life_threatening,
      equipment_needed: condition.equipment_needed,
      brings_own_equipment: condition.brings_own_equipment,
      school_aide: condition.school_aide ?? "not_provided",
      recognizes_symptoms: condition.recognizes_symptoms ?? "not_provided",
      notes_raw: condition.notes_raw ?? null,
      provenance: condition.provenance,
      risk_determination_source: condition.risk_determination_source ?? null,
      exposure_modes: condition.exposure_modes ?? null,
      past_events_background: condition.past_events_background ?? null,
      prevention_and_equipment: condition.prevention_and_equipment ?? null,
      completion_basis: condition.completion_basis ?? null,
    });
    if (error) throw new Error(error.message);
  }

  await admin.from("medical_case_state").upsert({
    youth_id: youthId,
    treatment_status: "new",
    freshness_status: "not_verified",
    share_status: "needs_review",
    updated_at: new Date().toISOString(),
  });

  const { data: stored } = await admin
    .from("medical_conditions")
    .select(
      "condition_kind, triggers_raw, exposure_modes, past_events_background, prevention_and_equipment, equipment_needed, brings_own_equipment, school_aide, recognizes_symptoms, notes_raw, completion_basis",
    )
    .eq("youth_id", youthId);

  const allergy = stored?.find((c) => c.condition_kind === "allergy");
  const other = stored?.find((c) => c.condition_kind === "other_sensitivity");
  const checks = [
    ["allergy.triggers", allergy?.triggers_raw === "קיווי"],
    ["allergy.exposure", allergy?.exposure_modes === "אכילה ומגע"],
    ["allergy.equip_raw", String(allergy?.prevention_and_equipment || "").includes("אפיפן ג׳וניור")],
    ["allergy.draft", String(allergy?.prevention_and_equipment || "").includes(DERIVED_DRAFT_MARKER)],
    ["allergy.notes", allergy?.notes_raw === "אימות ייבוא חדש — שני מסלולים"],
    ["allergy.recognizes", allergy?.recognizes_symptoms === "yes"],
    ["other.triggers", other?.triggers_raw === "אור חזק ומאמץ"],
    ["other.exposure_null", other?.exposure_modes === null],
    ["other.equip_not_provided", other?.equipment_needed === "not_provided"],
    ["other.draft", String(other?.prevention_and_equipment || "").includes(DERIVED_DRAFT_MARKER)],
  ] as const;

  const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
  if (failed.length) {
    console.error("STORED", JSON.stringify(stored, null, 2));
    throw new Error(`DB assertions failed: ${failed.join(", ")}`);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        youth_id: youthId,
        href: `/medical/youth/${youthId}`,
        link: `http://localhost:3000/medical/youth/${youthId}`,
        display_name: `${FIRST} ${LAST}`,
        stored,
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
