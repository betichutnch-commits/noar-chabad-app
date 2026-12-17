/**
 * Seeds ONE clearly labeled synthetic approved card so the user can inspect
 * `/medical/cards` and test live PDF/print output (color & B&W).
 * Cleans up the temporary synthetic approver user immediately after publishing.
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

const tag = `demo-card-${Date.now()}`;
const email = `${tag}@synthetic.local`;
const password = `Synth!${Date.now()}Aa1`;

let tempUserId = null;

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

  const { data: youth, error: yErr } = await admin
    .from("youth_participants")
    .insert({
      first_name: "תמר",
      last_name: "כהן (דוגמה סינתטית)",
      identity_number: "998877665",
    })
    .select("id")
    .single();
  if (yErr) throw yErr;

  await admin.from("youth_affiliations").insert({
    youth_id: youth.id,
    department: "בת מלך",
    branch_raw: "רחובות",
    branch_key: "רחובות",
    grade: "ז׳",
    is_active: true,
  });

  await admin.from("medical_parent_reports").insert({
    youth_id: youth.id,
    source_label: "google_form",
    parent_filled_at: "2026-10-15T00:00:00Z",
    filler_name: "רחל כהן",
    consent_raw: "מאשרת שיתוף עם הצוות",
    raw_answers: {
      "אלרגיות": "אלרגיה קשה לבוטנים ואסתמה מאמצית קלה",
      "ציוד": "אפיפן 0.3 מ״ג ומשאף ונטולין",
    },
    content_hash: `hash-${tag}`,
  });

  await admin.from("medical_conditions").insert([
    {
      youth_id: youth.id,
      condition_kind: "allergy",
      description_raw: "אלרגיה לבוטנים",
      triggers_raw: "אכילה ומגע ישיר",
      life_threatening: "yes",
      risk_determination_source: "מסמך רפואי (מכתב אלרגולוג) ודיווח הורה",
      exposure_modes: "אכילה ומגע ישיר. לפי ההורה אין תגובה משאיפה מרחוק.",
      past_events_background:
        "לפני שנתיים הופיעו התנפחות שפתיים ופריחה לאחר טעימת עוגייה שהכילה בוטנים.",
      prevention_and_equipment:
        "הימנעות מוחלטת מבוטנים ומוצרים המכילים בוטנים. החניכה מביאה מזרק אפיפן 0.3 מ״ג בתיק האישי — יש לוודא זמינות ותוקף לפני היציאה.",
      equipment_needed: "yes",
      brings_own_equipment: "yes",
      symptom_instructions:
        "בהופעת תסמיני תגובה אלרגית: להזריק אפיפן 0.3 מ״ג, להזעיק מיד מד״א (101) ולעדכן את ההורה.",
      symptom_instructions_origin: "מכתב אלרגולוג שנמסר ע״י ההורה (15/10/2026)",
      completion_basis: "שיחת אימות עם האם רחל כהן",
      provenance: "parent_said",
      updated_by: tempUserId,
      updated_at: new Date().toISOString(),
    },
    {
      youth_id: youth.id,
      condition_kind: "other_sensitivity",
      description_raw: "אסתמה מאמצית",
      triggers_raw: "מאמץ גופני ממושך",
      life_threatening: "no",
      risk_determination_source: "דיווח הורה",
      exposure_modes: "מאמץ גופני ממושך (ריצה / עליות).",
      past_events_background: "קוצר נשימה קל לפני כחצי שנה בפעילות ספורטיבית.",
      prevention_and_equipment: "החניכה מביאה משאף ונטולין אישי בתיק.",
      equipment_needed: "yes",
      brings_own_equipment: "yes",
      symptom_instructions:
        "להפסיק מאמץ, לשבת במנוחה, להשתמש במשאף לפי ההנחיה ולעדכן את ההורה.",
      symptom_instructions_origin: "שיחה עם האם רחל כהן (02/12/2026)",
      completion_basis: "שיחת אימות עם האם רחל כהן",
      provenance: "parent_said",
      updated_by: tempUserId,
      updated_at: new Date().toISOString(),
    },
  ]);

  const nowIso = new Date().toISOString();
  await admin.from("medical_contacts").insert([
    {
      youth_id: youth.id,
      name: "רחל כהן",
      relation: "אם",
      phone: "050-1112233",
      needs_review: false,
      verified_with_parent: true,
      verified_at: nowIso,
      verified_by: tempUserId,
      verification_basis: "אומת בשיחה עם האם (נתון סינתטי)",
    },
    {
      youth_id: youth.id,
      name: "דוד כהן",
      relation: "אב",
      phone: "052-4445566",
      needs_review: false,
      verified_with_parent: true,
      verified_at: nowIso,
      verified_by: tempUserId,
      verification_basis: "אומת בשיחה עם האם (נתון סינתטי)",
    },
  ]);

  await admin.from("medical_case_state").insert({
    youth_id: youth.id,
    treatment_status: "ready_to_approve",
    freshness_status: "verified_with_parent",
    freshness_verified_at: nowIso.slice(0, 10),
    freshness_verified_by: tempUserId,
    freshness_verification_basis: "שיחת אימות עדכניות מול האם (נתון סינתטי)",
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

  console.log("CREATED SYNTHETIC APPROVED CARD:");
  console.log("  youth_id:", youth.id);
  console.log("  version_id:", pub.version_id);
  console.log("  name: תמר כהן (דוגמה סינתטית)");
} finally {
  if (tempUserId) {
    await admin.from("medical_user_grants").delete().eq("user_id", tempUserId);
    await admin.auth.admin.deleteUser(tempUserId);
  }
}
