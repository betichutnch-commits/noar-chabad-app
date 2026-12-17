/**
 * Seed synthetic parent-form invites after migration is applied.
 * Creates one unopened invite for manual testing (never auto-opened).
 * Does not print medical answers. Does not send messages.
 *
 *   MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1 node scripts/seed-synth-parent-form-invite.mjs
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
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
if (url.includes("ehndiifaaobawrnlcqld") && process.env.MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC !== "1") {
  console.error("Set MEDICAL_ALLOW_EXISTING_FOR_SYNTHETIC=1 for existing project");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
const appOrigin = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");

function token() {
  return randomBytes(24).toString("base64url");
}
function hash(t) {
  return createHash("sha256").update(t, "utf8").digest("hex");
}

async function ensureSynthYouth() {
  const knownId = "8dc24395-9c9d-47ae-adb0-d83b0453a680";
  const { data: existing } = await supabase
    .from("youth_participants")
    .select("id, first_name")
    .eq("id", knownId)
    .maybeSingle();

  if (existing?.id) {
    return { youthId: existing.id, firstName: existing.first_name || "סינתטית" };
  }

  const firstName = "סינתטית";
  const { data: created, error } = await supabase
    .from("youth_participants")
    .insert({
      first_name: firstName,
      last_name: "לבדיקה",
      identity_number: null,
      identity_match_status: "needs_review",
      identity_review_notes: "SYNTH-PARENT-FORM minimal youth",
    })
    .select("id, first_name")
    .single();
  if (error || !created) {
    console.error("Youth create failed:", error?.message);
    process.exit(1);
  }
  await supabase.from("youth_affiliations").insert({
    youth_id: created.id,
    department: "כללי",
    branch_raw: "סינתטי",
    branch_key: "synth",
    grade: null,
    is_active: true,
  });
  await supabase.from("medical_case_state").upsert({
    youth_id: created.id,
    treatment_status: "new",
    freshness_status: "not_verified",
    share_status: "unclear",
    updated_at: new Date().toISOString(),
  });
  return { youthId: created.id, firstName: created.first_name || firstName };
}

function buildMessage(firstName, link) {
  return [
    "שלום,",
    "",
    `מבקשים למלא שאלון רפואי קצר עבור ${firstName}.`,
    `הקישור אישי ומוגבל בזמן.`,
    "",
    link,
    "",
    "אין לשתף את הקישור עם אחרים.",
  ].join("\n");
}

async function insertInvite({ youthId, firstName, rawToken, staffNote, status, expiresAt, extra = {} }) {
  const link = `${appOrigin}/parent-medical/${rawToken}`;
  const { data: invite, error } = await supabase
    .from("medical_parent_invites")
    .insert({
      youth_id: youthId,
      token_hash: hash(rawToken),
      status,
      expires_at: expiresAt,
      staff_note: staffNote,
      message_body: status === "created" ? buildMessage(firstName, link) : null,
      draft_payload:
        status === "created"
          ? {
              fields: { first_name: firstName },
              unknown_fields: [],
              other_conditions: [],
              attachments: [],
            }
          : {},
      source_label: "parent_form",
      ...extra,
    })
    .select("id, status, expires_at, session_binding_hash, opened_at, submitted_report_id")
    .single();
  if (error) {
    console.error("Invite insert failed:", error.message);
    console.error("Apply migration 20261216120000_medical_parent_form_invites.sql first.");
    process.exit(1);
  }
  if (status === "created") {
    await supabase.from("medical_parent_invite_events").insert({
      invite_id: invite.id,
      event_type: "created",
      detail: { synth: true, staff_note: staffNote },
    });
  }
  return { invite, link, rawToken };
}

const { youthId, firstName } = await ensureSynthYouth();
const expires = new Date(Date.now() + 14 * 86400000).toISOString();

// Unopened invite for manual user testing — do not open/bind in scripts.
const unopened = await insertInvite({
  youthId,
  firstName,
  rawToken: token(),
  staffNote: "SYNTH parent-form invite UNOPENED",
  status: "created",
  expiresAt: expires,
});

// Negative-path fixtures (tokens only for automated checks; not for parents).
const cancelled = await insertInvite({
  youthId,
  firstName,
  rawToken: token(),
  staffNote: "SYNTH cancelled",
  status: "cancelled",
  expiresAt: expires,
  extra: { cancelled_at: new Date().toISOString() },
});
const expired = await insertInvite({
  youthId,
  firstName,
  rawToken: token(),
  staffNote: "SYNTH expired",
  status: "expired",
  expiresAt: new Date(Date.now() - 86400000).toISOString(),
});

console.log(
  JSON.stringify(
    {
      youth_id: youthId,
      case_url: `${appOrigin}/medical/youth/${youthId}`,
      form_url: unopened.link,
      invite_id: unopened.invite.id,
      status: unopened.invite.status,
      session_binding_hash: unopened.invite.session_binding_hash,
      opened_at: unopened.invite.opened_at,
      expires_at: unopened.invite.expires_at,
      note: "form_url is unopened — bind only after explicit start in the UI. No messages sent.",
      fixtures: {
        cancelled_test_url: cancelled.link,
        expired_test_url: expired.link,
        wrong_token_url: `${appOrigin}/parent-medical/not-a-real-token-xxxxx`,
      },
    },
    null,
    2,
  ),
);
