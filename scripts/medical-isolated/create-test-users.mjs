/**
 * Create synthetic Auth users + profiles + medical_user_grants on an ISOLATED project.
 * Reads .env.medical-isolated.local (never prints secret keys).
 *
 * Usage (from repo root, after filling the env file):
 *   node --env-file=.env.medical-isolated.local scripts/medical-isolated/create-test-users.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const ORG_REF = "ehndiifaaobawrnlcqld";

function loadEnvFileFallback() {
  const path = resolve(process.cwd(), ".env.medical-isolated.local");
  if (!existsSync(path)) return;
  if (process.env.MEDICAL_TEST_SUPABASE_URL && process.env.MEDICAL_TEST_SERVICE_ROLE_KEY) return;
  const text = readFileSync(path, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFileFallback();

const url = process.env.MEDICAL_TEST_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const serviceKey = process.env.MEDICAL_TEST_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (!url || !serviceKey) {
  console.error("Missing MEDICAL_TEST_SUPABASE_URL / MEDICAL_TEST_SERVICE_ROLE_KEY (or NEXT_PUBLIC_* / SUPABASE_SERVICE_ROLE_KEY) in .env.medical-isolated.local");
  process.exit(1);
}

if (url.includes(ORG_REF)) {
  console.error("Refusing to run against organization production project.");
  process.exit(1);
}

const host = (() => {
  try {
    return new URL(url).host;
  } catch {
    return "(invalid-url)";
  }
})();
console.log(`Target host: ${host}`);

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const password =
  process.env.MEDICAL_TEST_USER_PASSWORD || "MedicalTest-ChangeMe-2026!";

const users = [
  {
    email: "medical.intake@example.test",
    label: "intake",
    grants: [
      { capability: "intake", scope_type: "department", department: "בת מלך" },
      { capability: "view_full_case", scope_type: "department", department: "בת מלך" },
      { capability: "approve", scope_type: "department", department: "בת מלך" },
    ],
  },
  {
    email: "medical.card@example.test",
    label: "card",
    grants: [
      {
        capability: "view_staff_card",
        scope_type: "branch",
        department: "בת מלך",
        branch_raw: "סניף בדיקה א",
        branch_key: "סניף בדיקה א".toLowerCase(),
      },
    ],
  },
  {
    email: "medical.grants@example.test",
    label: "manage_grants",
    grants: [{ capability: "manage_grants", scope_type: "all" }],
  },
];

async function ensureUser(email) {
  const { data: listed, error: listErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (listErr) throw listErr;
  const existing = (listed?.users || []).find((u) => u.email === email);
  if (existing) return existing;

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      status: "approved",
      full_name: `Synthetic ${email.split("@")[0]}`,
      role: "branch",
    },
  });
  if (error) throw error;
  return data.user;
}

async function upsertProfile(user) {
  const { error } = await admin.from("profiles").upsert({
    id: user.id,
    email: user.email,
    full_name: user.user_metadata?.full_name || user.email,
    role: "branch",
    status: "approved",
    is_approved: true,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

async function upsertGrants(userId, grants) {
  for (const g of grants) {
    const row = {
      user_id: userId,
      capability: g.capability,
      scope_type: g.scope_type,
      department: g.department ?? null,
      branch_raw: g.branch_raw ?? null,
      branch_key: g.branch_key ?? null,
    };
    const { error } = await admin.from("medical_user_grants").insert(row);
    if (error && !String(error.message || "").toLowerCase().includes("duplicate")) {
      // Unique index may use coalesce — retry is fine if already seeded
      if (error.code !== "23505") throw error;
    }
  }
}

const created = [];
for (const spec of users) {
  const user = await ensureUser(spec.email);
  await upsertProfile(user);
  await upsertGrants(user.id, spec.grants);
  created.push({ label: spec.label, email: spec.email, userId: user.id });
}

console.log("Synthetic users ready (password from MEDICAL_TEST_USER_PASSWORD or default):");
for (const row of created) {
  console.log(`- ${row.label}: ${row.email}  userId=${row.userId}`);
}
console.log("Done. Do not commit credentials. Integration tests remain unrun until you execute them.");
