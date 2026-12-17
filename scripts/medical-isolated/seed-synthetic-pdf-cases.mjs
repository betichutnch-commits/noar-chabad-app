/**
 * Seeds TWO additional synthetic approved cards for PDF/pagination verification:
 * 1. Single-condition card (fits 1 page).
 * 2. Long multi-condition card (spans 2+ pages to verify page breaks, repeating header/footer,
 *    and real page numbering).
 *
 * Does NOT modify any existing data. Cleans up its temporary approver user immediately.
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const envPath = path.resolve(process.cwd(), ".env.local");
const env = {};
for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (!m) continue;
  let val = m[2].trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1);
  }
  env[m[1]] = val;
}

const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const tag = `pdf-cases-${Date.now()}`;
const email = `${tag}@synthetic.local`;
const password = `Synth!${Date.now()}Aa1`;

let tempUserId = null;

async function seedAndPublish(userClient, spec) {
  const { data: youth, error: yErr } = await admin
    .from("youth_participants")
    .insert({
      first_name: spec.firstName,
      last_name: spec.lastName,
      identity_number: spec.idNum,
    })
    .select("id")
    .single();
  if (yErr) throw yErr;

  await admin.from("youth_affiliations").insert({
    youth_id: youth.id,
    department: spec.department,
    branch_raw: spec.branch,
    branch_key: spec.branch,
    grade: spec.grade,
    is_active: true,
  });

  await admin.from("medical_parent_reports").insert({
    youth_id: youth.id,
    source_label: "google_form",
    parent_filled_at: "2026-10-20T00:00:00Z",
    filler_name: spec.parentName,
    consent_raw: "מאשרת שיתוף עם הצוות",
    raw_answers: { "הערה": "נתון סינתטי לבדיקת הדפסה" },
    content_hash: `hash-${tag}-${spec.idNum}`,
  });

  const nowIso = new Date().toISOString();
  await admin.from("medical_conditions").insert(
    spec.conditions.map((c) => ({
      youth_id: youth.id,
      ...c,
      provenance: "parent_said",
      completion_basis: "שיחת אימות עם ההורה (נתון סינתטי)",
      updated_by: tempUserId,
      updated_at: nowIso,
    })),
  );

  await admin.from("medical_contacts").insert(
    spec.contacts.map((ct) => ({
      youth_id: youth.id,
      ...ct,
      needs_review: false,
      verified_with_parent: true,
      verified_at: nowIso,
      verified_by: tempUserId,
      verification_basis: "שיחת אימות עם ההורה (נתון סינתטי)",
    })),
  );

  await admin.from("medical_case_state").insert({
    youth_id: youth.id,
    treatment_status: "ready_to_approve",
    freshness_status: "verified_with_parent",
    freshness_verified_at: nowIso.slice(0, 10),
    freshness_verified_by: tempUserId,
    freshness_verification_basis: "אימות עדכניות מול ההורה (נתון סינתטי)",
    share_status: "granted",
    share_verified_at: nowIso,
    share_verified_by: tempUserId,
    share_verification_basis: "אישור שיתוף מפורש לצוות (נתון סינתטי)",
  });

  const { data: prevData, error: prevErr } = await userClient.rpc("medical_get_approval_preview", {
    p_youth_id: youth.id,
  });
  if (prevErr) throw prevErr;
  const prev = Array.isArray(prevData) ? prevData[0] : prevData;

  const { data: pubData, error: pubErr } = await userClient.rpc("medical_approve_and_publish", {
    p_youth_id: youth.id,
    p_expected_draft_revision: prev.draft_revision,
    p_expected_draft_hash: prev.draft_hash,
  });
  if (pubErr) throw pubErr;
  const pub = Array.isArray(pubData) ? pubData[0] : pubData;
  return { youthId: youth.id, versionId: pub.version_id, name: `${spec.firstName} ${spec.lastName}` };
}

try {
  const { data: uData, error: uErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { status: "approved", full_name: "ממונה רפואה (סינתטי)", role: "branch" },
  });
  if (uErr) throw uErr;
  tempUserId = uData.user.id;

  await admin.from("medical_user_grants").insert([
    { user_id: tempUserId, capability: "view_full_case", scope_type: "all" },
    { user_id: tempUserId, capability: "approve", scope_type: "all" },
  ]);

  const userClient = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signErr } = await userClient.auth.signInWithPassword({ email, password });
  if (signErr) throw signErr;

  const single = await seedAndPublish(userClient, {
    firstName: "נועה",
    lastName: "שפירא (דוגמה סינתטית — מצב אחד)",
    idNum: "997766551",
    department: "בת מלך",
    branch: "פתח תקווה",
    grade: "ו׳",
    parentName: "מירי שפירא",
    conditions: [
      {
        condition_kind: "other_sensitivity",
        description_raw: "צליאק (רגישות לגלוטן)",
        triggers_raw: "אכילת מזון המכיל גלוטן או זיהום משני",
        life_threatening: "no",
        risk_determination_source: "דיווח הורה",
        exposure_modes: "אכילה בלבד, כולל זיהום משני במשטחי הכנה ובכלי הגשה משותפים.",
        past_events_background: "אובחנה לפני שלוש שנים. בעבר כאבי בטן לאחר חשיפה בשוגג.",
        prevention_and_equipment:
          "הקפדה על ארוחות סגורות ומסומנות ללא גלוטן בלבד. אין צורך בציוד רפואי מיוחד.",
        equipment_needed: "no",
        brings_own_equipment: "not_applicable",
        symptom_instructions:
          "במקרה של אכילה בשוגג או כאבי בטן: לאפשר מנוחה ושתייה; לעדכן את ההורה בהקדם.",
        symptom_instructions_origin: "דיווח האם מירי שפירא (20/10/2026)",
      },
    ],
    contacts: [{ name: "מירי שפירא", relation: "אם", phone: "054-2223344" }],
  });

  const longCase = await seedAndPublish(userClient, {
    firstName: "מיכל",
    lastName: "אברהמי (דוגמה סינתטית — טקסט ארוך)",
    idNum: "997766552",
    department: "בת מלך",
    branch: "ירושלים",
    grade: "ח׳",
    parentName: "אסתר אברהמי",
    conditions: [
      {
        condition_kind: "allergy",
        description_raw: "אלרגיה לשומשום וטחינה",
        triggers_raw: "אכילה ומגע ישיר",
        life_threatening: "yes",
        risk_determination_source: "מסמך רפואי (מרפאת אלרגיה) ודיווח הורה",
        exposure_modes:
          "אכילה של שומשום, טחינה, חלבה, חומוס או מאפים עם ציפוי שומשום; מגע ישיר בעור או בשפתיים עם כלי הגשה שנגעו בטחינה. לפי ההורה אין תגובה משאיפה בחלל פתוח אך יש להרחיק משולחן ההגשה.",
        past_events_background:
          "בגיל 7 תגובה מערכתית חריפה לאחר טעימת כפית חומוס שכללה קוצר נשימה, נפיחות בשפתיים ופריחה מפושטת, וטופלה במזרק אפיפן ובפינוי למיון. בגיל 10 תגובה עורית קלה לאחר מגע בשאריות שומשום על שולחן.",
        prevention_and_equipment:
          "איסור מוחלט על הגשת טחינה, חלבה, חומוס או מאפים עם שומשום בקרבת החניכה. יש לבדוק תוויות רכיבים בכל חטיף וארוחה, ולהכין מראש מנה נפרדת ומסומנת. החניכה נושאת שני מזרקי אפיפן 0.3 מ״ג בתוקף בתיק האישי — יש לוודא זמינותם לפני כל יציאה מהסניף ולוודא שהמדריכה המלווה יודעת היכן הם נמצאים.",
        equipment_needed: "yes",
        brings_own_equipment: "yes",
        symptom_instructions:
          "להפסיק מיד אכילה ולבודד את מקור החשיפה; להזריק אפיפן 0.3 מ״ג לשריר הירך החיצוני בהופעת נפיחות, קוצר נשימה או סחרחורת; להזעיק מד״א (101) ולדווח על תגובה אנפילקטית ומתן אפיפן; להשכיב את החניכה ולהרים רגליים אם אין קושי בנשימה; לעדכן מיד את ההורה ולשמור את המזרק המשומש לצוות הרפואי.",
        symptom_instructions_origin: "מכתב מרפאת אלרגיה (01/09/2026) ואישור האם אסתר אברהמי",
      },
      {
        condition_kind: "other_sensitivity",
        description_raw: "רגישות ללקטוז",
        triggers_raw: "אכילת מוצרי חלב",
        life_threatening: "no",
        risk_determination_source: "דיווח הורה",
        exposure_modes: "אכילה או שתייה של מוצרי חלב ניגר וגבינות רכות. גבינה צהובה בכמות קטנה לרוב אינה גורמת לתסמינים.",
        past_events_background:
          "כאבי בטן ואי־נוחות במערכת העיכול לאחר שתיית שוקו או אכילת מעדני חלב בטיולים קודמים בשנה האחרונה.",
        prevention_and_equipment:
          "לספק חלופה פרווה או דלת־לקטוז בארוחות חלביות. החניכה מביאה כדורי לקטאז אישיים לפי הצורך.",
        equipment_needed: "no",
        brings_own_equipment: "yes",
        symptom_instructions:
          "לאפשר מנוחה ושתייה מרובה; להימנע ממוצרי חלב נוספים בהמשך היום; לעדכן את ההורה אם הכאב נמשך.",
        symptom_instructions_origin: "דיווח האם אסתר אברהמי (20/10/2026)",
      },
      {
        condition_kind: "other_sensitivity",
        description_raw: "רגישות לשמש (פריחת חום)",
        triggers_raw: "חשיפה ממושכת לשמש ישירה",
        life_threatening: "no",
        risk_determination_source: "דיווח הורה",
        exposure_modes: "שהייה ממושכת בשמש ישירה בשעות הצהריים ללא כובע והגנה.",
        past_events_background: "פריחה מגרדת בזרועות ובפנים בטיול קיץ לפני שנה לאחר מסלול חשוף לשמש.",
        prevention_and_equipment:
          "הקפדה על כובע רחב שוליים, חולצה ארוכה קלה ומריחת קרם הגנה SPF50 שהחניכה מביאה בתיק, והפסקות שתייה בצל.",
        equipment_needed: "no",
        brings_own_equipment: "yes",
        symptom_instructions:
          "להעביר למקום מוצל וקריר; להרטיב את האזור במים קרירים; לעדכן את ההורה בסיום הפעילות או מיד אם הפריחה מחמירה.",
        symptom_instructions_origin: "דיווח האם אסתר אברהמי (20/10/2026)",
      },
    ],
    contacts: [
      { name: "אסתר אברהמי", relation: "אם", phone: "050-7778899" },
      { name: "יוסף אברהמי", relation: "אב", phone: "052-6665544" },
    ],
  });

  console.log("CREATED 2 SYNTHETIC PDF TEST CARDS:");
  console.log("  1) Single condition:", single.youthId, "|", single.name);
  console.log("  2) Long multi-page:", longCase.youthId, "|", longCase.name);
} finally {
  if (tempUserId) {
    await admin.from("medical_user_grants").delete().eq("user_id", tempUserId);
    await admin.auth.admin.deleteUser(tempUserId);
  }
}
