/**
 * Grant explicit medical_user_grants to the user UUID(s) listed in MEDICAL_DEMO_INTAKE_USER_IDS
 * in .env.local (after the 2 medical migrations have been applied).
 *
 * Usage:
 *   node --env-file=.env.local scripts/medical-isolated/grant-my-user.mjs
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const rawIds = process.env.MEDICAL_DEMO_INTAKE_USER_IDS || "";

if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}

const userIds = rawIds
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

if (userIds.length === 0) {
  console.error("No user UUID found in MEDICAL_DEMO_INTAKE_USER_IDS in .env.local");
  process.exit(1);
}

const sb = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const capabilities = ["intake", "view_full_case", "approve", "manage_grants"];

for (const userId of userIds) {
  for (const capability of capabilities) {
    const { error } = await sb.from("medical_user_grants").insert({
      user_id: userId,
      capability,
      scope_type: "all",
      department: null,
      branch_raw: null,
      branch_key: null,
    });
    if (error && error.code !== "23505" && !String(error.message || "").toLowerCase().includes("duplicate")) {
      console.error(`Failed granting ${capability} to ${userId}:`, error.message);
      process.exit(1);
    }
  }
  console.log(`Granted [${capabilities.join(", ")}] (scope: all) to user ${userId}`);
}
