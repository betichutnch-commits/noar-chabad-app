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

const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const checks = [
  ["medical_contacts (20261202172000)", "medical_contacts", "verified_with_parent,verification_basis"],
  ["medical_case_state (20261202172000)", "medical_case_state", "share_verified_by,freshness_verified_by,freshness_verification_basis"],
  ["medical_flags (20261202172000)", "medical_flags", "resolved_by,resolution_note"],
  ["medical_conditions (doc sections)", "medical_conditions", "risk_determination_source,exposure_modes,past_events_background,prevention_and_equipment,symptom_instructions,symptom_instructions_origin"],
];

for (const [label, table, cols] of checks) {
  const { error } = await sb.from(table).select(cols).limit(1);
  console.log(`${label}: ${error ? `MISSING (${error.message})` : "EXISTS"}`);
}
