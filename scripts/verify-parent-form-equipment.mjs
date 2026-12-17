/**
 * Live check: draft save/reload + submit with multi-item equipment.
 *
 *   MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1 node scripts/verify-parent-form-equipment.mjs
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
if (!url || !key) {
  console.error("Missing env");
  process.exit(1);
}
if (url.includes("ehndiifaaobawrnlcqld") && process.env.MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC !== "1") {
  console.error("Set MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
const youthId = "8dc24395-9c9d-47ae-adb0-d83b0453a680";

function token() {
  return randomBytes(24).toString("base64url");
}
function hash(t) {
  return createHash("sha256").update(t, "utf8").digest("hex");
}
function parseSetCookie(res) {
  if (typeof res.headers.getSetCookie === "function") return res.headers.getSetCookie();
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
}
function cookieHeader(jar) {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function api(method, path, { jar, body } = {}) {
  const init = {
    method,
    headers: {
      ...(jar?.size ? { cookie: cookieHeader(jar) } : {}),
    },
  };
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${appOrigin}${path}`, init);
  for (const raw of parseSetCookie(res)) {
    const part = raw.split(";")[0];
    const eq = part.indexOf("=");
    if (eq > 0 && jar) jar.set(part.slice(0, eq), part.slice(eq + 1));
  }
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const rawToken = token();
const { data: invite, error } = await supabase
  .from("medical_parent_invites")
  .insert({
    youth_id: youthId,
    token_hash: hash(rawToken),
    status: "created",
    expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    staff_note: "SYNTH verify equipment multi-item",
    draft_payload: { fields: { first_name: "סינתטית" }, unknown_fields: [], other_conditions: [], attachments: [], equipment: {} },
    source_label: "parent_form",
  })
  .select("id")
  .single();
if (error) {
  console.error(error.message);
  process.exit(1);
}

const jar = new Map();
const start = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/start`, {
  jar,
  body: {},
});
if (start.status !== 200) {
  console.error("start failed", start);
  process.exit(1);
}

const answers = {
  fields: {
    filler_name: "הורה סינתטי",
    filler_phone: "0501234567",
    first_name: "סינתטית",
    last_name: "לבדיקה",
    consent_raw: "מאשר/ת שיתוף עם הצוות",
    has_allergy_yes_no: "כן",
    allergy_triggers: "בוטנים",
    allergy_life_threatening: "כן",
    allergy_equipment_needed: "כן",
    allergy_brings_equipment: "כן",
    other_sensitivity_prompt: "לא",
    emergency_phones_raw: "0501234567",
  },
  unknown_fields: [],
  other_conditions: [],
  attachments: [],
  equipment: {
    allergy: {
      needed: "כן",
      items: [
        { id: "i1", description: "מזרק" },
        { id: "i2", description: "משאף" },
      ],
      brought_by: "ההורה מביא",
      availability_responsibility: "ההורה מוודא לפני יציאה",
      instructions_given: "לפי דף שנמסר מהרופא",
      attachment_ids: [],
      unknown_fields: [],
    },
  },
};

const draft = await api("PUT", `/api/parent-medical/${encodeURIComponent(rawToken)}/draft`, {
  jar,
  body: { answers },
});
const peek = await api("GET", `/api/parent-medical/${encodeURIComponent(rawToken)}`, { jar });
const reloadedItems = peek.json?.answers?.equipment?.allergy?.items || [];
const draftOk =
  draft.status === 200 &&
  peek.status === 200 &&
  reloadedItems.length === 2 &&
  reloadedItems.some((i) => i.description === "מזרק") &&
  reloadedItems.some((i) => i.description === "משאף");

const submit = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/submit`, {
  jar,
  body: { answers },
});

const { data: conds } = await supabase
  .from("medical_conditions")
  .select(
    "id, condition_kind, equipment_needed, equipment_description, brings_own_equipment, equipment_availability_checker, prevention_and_equipment",
  )
  .eq("youth_id", youthId)
  .eq("source_report_id", submit.json?.report_id || "00000000-0000-0000-0000-000000000000");

const allergy = (conds || []).find((c) => c.condition_kind === "allergy");
const { data: report } = await supabase
  .from("medical_parent_reports")
  .select("id, raw_answers")
  .eq("id", submit.json?.report_id || "00000000-0000-0000-0000-000000000000")
  .maybeSingle();

const rawHasEquipment =
  typeof report?.raw_answers?.equipment_detail_json === "string" &&
  report.raw_answers.equipment_detail_json.includes("משאף");

const submitOk =
  submit.status === 200 &&
  allergy?.equipment_needed === "yes" &&
  String(allergy?.equipment_description || "").includes("מזרק") &&
  String(allergy?.equipment_description || "").includes("משאף") &&
  allergy?.brings_own_equipment === "yes" &&
  String(allergy?.equipment_availability_checker || "").includes("ההורה") &&
  String(allergy?.prevention_and_equipment || "").includes("טיוטה לבדיקה") &&
  String(allergy?.prevention_and_equipment || "").includes("ללא הסקת מינון") &&
  rawHasEquipment;

// Server rejects yes without items
const rawToken2 = token();
await supabase.from("medical_parent_invites").insert({
  youth_id: youthId,
  token_hash: hash(rawToken2),
  status: "created",
  expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
  staff_note: "SYNTH verify equipment reject",
  draft_payload: {},
  source_label: "parent_form",
});
const jar2 = new Map();
await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken2)}/start`, { jar: jar2, body: {} });
const bad = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken2)}/submit`, {
  jar: jar2,
  body: {
    answers: {
      ...answers,
      equipment: {
        allergy: {
          needed: "כן",
          items: [{ id: "x", description: "" }],
          brought_by: "",
          availability_responsibility: "",
          instructions_given: "",
          attachment_ids: [],
          unknown_fields: [],
        },
      },
    },
  },
});
const rejectOk = bad.status === 400;

console.log(
  JSON.stringify(
    {
      draft_reload_multi_items: draftOk,
      submit_maps_equipment_fields: submitOk,
      server_rejects_incomplete_equipment: rejectOk,
      invite_id: invite.id,
      report_id: submit.json?.report_id,
      allergy_condition: allergy,
      failed: !(draftOk && submitOk && rejectOk),
    },
    null,
    2,
  ),
);

process.exit(draftOk && submitOk && rejectOk ? 0 : 1);
