/**
 * Acceptance: two allergies + other medical → report → conditions isolated.
 * MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1 node scripts/verify-parent-form-multi-allergy.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "crypto";
import { readFileSync } from "fs";
import { resolve } from "path";

function loadEnvLocal() {
  try {
    const raw = readFileSync(resolve(process.cwd(), ".env.local"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
    }
  } catch {
    /* optional */
  }
}
loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const appOrigin = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
if (!url || !key || (url.includes("ehndiifaaobawrnlcqld") && process.env.MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC !== "1")) {
  console.error("Need env + MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
const youthId = "8dc24395-9c9d-47ae-adb0-d83b0453a680";
const token = () => randomBytes(24).toString("base64url");
const hash = (t) => createHash("sha256").update(t, "utf8").digest("hex");

function parseSetCookie(res) {
  if (typeof res.headers.getSetCookie === "function") return res.headers.getSetCookie();
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
}
function cookieHeader(jar) {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}
async function api(method, path, { jar, body } = {}) {
  const res = await fetch(`${appOrigin}${path}`, {
    method,
    headers: {
      ...(jar?.size ? { cookie: cookieHeader(jar) } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  for (const raw of parseSetCookie(res)) {
    const part = raw.split(";")[0];
    const eq = part.indexOf("=");
    if (eq > 0 && jar) jar.set(part.slice(0, eq), part.slice(eq + 1));
  }
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

function allergyBlock(id, title, equipName, signs, action) {
  return {
    id,
    title,
    life_threatening: "כן",
    exposure_modes: "בליעה",
    avoid: "",
    past_reactions: `תגובה ל${title}`,
    prevention_notes: `מניעה ל${title}`,
    event_recognition_signs: signs,
    recognizes_symptoms: "כן",
    action_instructions: action,
    equipment: {
      needed: "כן",
      items: [{ id: `${id}-item`, description: equipName }],
      brought_by: "ההורה מביא",
      availability_responsibility: "ההורה",
      instructions_given: `שימוש ב${equipName}`,
      attachment_ids: [],
      unknown_fields: [],
    },
    unknown_fields: [],
  };
}

const rawToken = token();
const { data: invite, error: invErr } = await supabase
  .from("medical_parent_invites")
  .insert({
    youth_id: youthId,
    token_hash: hash(rawToken),
    status: "created",
    expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    staff_note: "SYNTH multi-allergy acceptance",
    draft_payload: {},
    source_label: "parent_form",
  })
  .select("id")
  .single();
if (invErr) {
  console.error(invErr.message);
  process.exit(1);
}

const jar = new Map();
await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/start`, { jar, body: {} });

const answers = {
  fields: {
    filler_name: "הורה סינתטי",
    filler_phone: "0501234567",
    first_name: "סינתטית",
    last_name: "לבדיקה",
    consent_raw: "מאשר/ת שיתוף עם הצוות",
    has_allergy_yes_no: "כן",
    other_sensitivity_prompt: "כן",
    emergency_phones_raw: "אמא — 0501234567\nאבא — 0507654321",
  },
  freshness_declaration: "כן",
  unknown_fields: [],
  attachments: [],
  allergies: [
    allergyBlock("alg1", "בוטנים", "מזרק-בוטנים", "נפיחות שפתיים", "להזעיק עזרה ולהודיע להורים — בוטנים"),
    allergyBlock("alg2", "שומשום", "משאף-שומשום", "קושי בנשימה", "להרחיק מחשיפה ולהודיע להורים — שומשום"),
  ],
  other_conditions: [
    {
      id: "oth1",
      title: "אסטמה",
      life_threatening: "לא",
      exposure_modes: "",
      avoid: "מאמץ חזק בקור",
      past_reactions: "שיעול במאמץ",
      prevention_notes: "משאף לפני מאמץ",
      event_recognition_signs: "שיעול וצפצוף",
      recognizes_symptoms: "כן",
      action_instructions: "לתת משאף ולהודיע להורים",
      equipment: {
        needed: "כן",
        items: [{ id: "asthma-item", description: "משאף אסטמה" }],
        brought_by: "החניכה מביאה",
        availability_responsibility: "ההורה",
        instructions_given: "2 שאיפות לפי דף",
        attachment_ids: [],
        unknown_fields: [],
      },
      unknown_fields: [],
    },
  ],
};

const draft = await api("PUT", `/api/parent-medical/${encodeURIComponent(rawToken)}/draft`, {
  jar,
  body: { answers },
});
const peek = await api("GET", `/api/parent-medical/${encodeURIComponent(rawToken)}`, { jar });
const draftOk =
  draft.status === 200 &&
  (peek.json?.answers?.allergies || []).length === 2 &&
  (peek.json?.answers?.other_conditions || []).length === 1;

const submit = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/submit`, {
  jar,
  body: { answers },
});

const reportId = submit.json?.report_id;
const { data: report } = await supabase
  .from("medical_parent_reports")
  .select("id, raw_answers, consent_raw")
  .eq("id", reportId || "00000000-0000-0000-0000-000000000000")
  .maybeSingle();

const { data: conds } = await supabase
  .from("medical_conditions")
  .select(
    "id, condition_kind, description_raw, triggers_raw, event_recognition_signs, symptom_instructions, equipment_description, prevention_and_equipment, action_instructions_source_kind, risk_source_kind",
  )
  .eq("source_report_id", reportId || "00000000-0000-0000-0000-000000000000");

const allergies = (conds || []).filter((c) => c.condition_kind === "allergy");
const others = (conds || []).filter((c) => c.condition_kind === "other_sensitivity");
const peanuts = allergies.find((c) => String(c.triggers_raw || "").includes("בוטנים"));
const sesame = allergies.find((c) => String(c.triggers_raw || "").includes("שומשום"));
const asthma = others.find((c) => String(c.description_raw || "").includes("אסטמה"));

const isolated =
  peanuts &&
  sesame &&
  asthma &&
  String(peanuts.symptom_instructions || "").includes("בוטנים") &&
  !String(peanuts.symptom_instructions || "").includes("שומשום") &&
  String(sesame.symptom_instructions || "").includes("שומשום") &&
  !String(sesame.symptom_instructions || "").includes("בוטנים") &&
  String(peanuts.equipment_description || "").includes("מזרק-בוטנים") &&
  String(sesame.equipment_description || "").includes("משאף-שומשום") &&
  String(asthma.equipment_description || "").includes("משאף אסטמה") &&
  peanuts.action_instructions_source_kind === "parent_said" &&
  peanuts.risk_source_kind === "parent_report" &&
  String(peanuts.prevention_and_equipment || "").includes("הוראות שימוש");

const caseUrl = `${appOrigin}/medical/youth/${youthId}`;
const formUrl = `${appOrigin}/parent-medical/${rawToken}`;

console.log(
  JSON.stringify(
    {
      draft_reload_multi: draftOk,
      submit_ok: submit.status === 200,
      isolated_conditions: Boolean(isolated),
      allergies_count: allergies.length,
      other_count: others.length,
      report_has_allergies_json: Boolean(report?.raw_answers?.allergies_json),
      report_has_freshness: Boolean(report?.raw_answers?.freshness_declaration),
      invite_id: invite.id,
      report_id: reportId,
      case_url: caseUrl,
      form_url_submitted: formUrl,
      note: "Form already submitted — use case_url for staff path (edit → preview → approve/PDF).",
      failed: !(draftOk && submit.status === 200 && isolated),
    },
    null,
    2,
  ),
);

process.exit(draftOk && submit.status === 200 && isolated ? 0 : 1);
