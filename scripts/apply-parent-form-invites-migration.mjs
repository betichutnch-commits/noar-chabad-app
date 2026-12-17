import { createClient } from "@supabase/supabase-js";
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

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing Supabase env");
  process.exit(1);
}

const sql = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261216120000_medical_parent_form_invites.sql"),
  "utf8",
);

// Management API SQL requires access token; service role cannot run arbitrary DDL via PostgREST.
// Probe whether tables already exist.
const supabase = createClient(url, key, { auth: { persistSession: false } });
const probe = await supabase.from("medical_parent_invites").select("id").limit(1);
if (!probe.error) {
  console.log("OK: medical_parent_invites already exists");
  process.exit(0);
}
console.log("Tables missing:", probe.error.message);
console.log("Apply this SQL in Supabase SQL Editor, then re-run seed:");
console.log("  supabase/migrations/20261216120000_medical_parent_form_invites.sql");
console.log("--- SQL START ---");
console.log(sql);
console.log("--- SQL END ---");
process.exit(2);
