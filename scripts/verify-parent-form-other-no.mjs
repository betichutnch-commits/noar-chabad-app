/**
 * Live: other prompt=no must not keep/require empty extras; draft reload + submit.
 * MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1 node scripts/verify-parent-form-other-no.mjs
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
  console.error("Missing env / MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1");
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

const rawToken = token();
await supabase.from("medical_parent_invites").insert({
  youth_id: youthId,
  token_hash: hash(rawToken),
  status: "created",
  expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
  staff_note: "SYNTH verify other=no",
  draft_payload: {},
  source_label: "parent_form",
});

const jar = new Map();
await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/start`, { jar, body: {} });

const stalePayload = {
  answers: {
    fields: {
      filler_name: "הורה סינתטי",
      filler_phone: "0501234567",
      first_name: "סינתטית",
      last_name: "לבדיקה",
      consent_raw: "מאשר/ת שיתוף עם הצוות",
      has_allergy_yes_no: "לא",
      other_sensitivity_prompt: "לא",
      other_sensitivity_description: "לא אמור להישמר",
      emergency_phones_raw: "0501234567",
    },
    unknown_fields: [],
    attachments: [],
    equipment: {},
    other_conditions: [
      {
        id: "stale-empty",
        description: "",
        life_threatening: "",
        avoid: "",
        past_reactions: "",
        school_aide: "",
        equipment_needed: "",
        brings_equipment: "",
        recognizes_symptoms: "",
        equipment: { needed: "", items: [], brought_by: "", availability_responsibility: "", instructions_given: "", attachment_ids: [], unknown_fields: [] },
        unknown_fields: [],
      },
    ],
  },
};

const draft = await api("PUT", `/api/parent-medical/${encodeURIComponent(rawToken)}/draft`, {
  jar,
  body: stalePayload,
});
const peek = await api("GET", `/api/parent-medical/${encodeURIComponent(rawToken)}`, { jar });
const reloaded = peek.json?.answers;
const draftCleared =
  draft.status === 200 &&
  Array.isArray(reloaded?.other_conditions) &&
  reloaded.other_conditions.length === 0 &&
  !reloaded?.fields?.other_sensitivity_description;

const submit = await api("POST", `/api/parent-medical/${encodeURIComponent(rawToken)}/submit`, {
  jar,
  body: stalePayload,
});
const { data: conds } = await supabase
  .from("medical_conditions")
  .select("id, condition_kind, description_raw")
  .eq("source_report_id", submit.json?.report_id || "00000000-0000-0000-0000-000000000000");
const noOtherCondition = submit.status === 200 && !(conds || []).some((c) => c.condition_kind === "other_sensitivity");

console.log(
  JSON.stringify(
    {
      draft_clears_stale_other_on_no: draftCleared,
      submit_no_empty_other_condition: noOtherCondition,
      report_id: submit.json?.report_id,
      conditions: conds,
      failed: !(draftCleared && noOtherCondition),
    },
    null,
    2,
  ),
);
process.exit(draftCleared && noOtherCondition ? 0 : 1);
