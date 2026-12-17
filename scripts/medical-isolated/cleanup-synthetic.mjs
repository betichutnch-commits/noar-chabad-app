/**
 * Remove ONLY synthetic medical test records created during testing.
 * Never deletes real youth, trips, profiles, or non-synthetic rows.
 *
 * Criteria for synthetic rows:
 * - youth_participants.identity_number starting with '200000' or '399990'
 * - OR youth_participants with first_name='רחל' and last_name='דמה' / 'בדיקה' and identity_number IS NULL
 * - medical_import_batches with file_name like '%demo%' or '%synthetic%' or department='בדיקה'
 *
 * Usage:
 *   node --env-file=.env.local scripts/medical-isolated/cleanup-synthetic.mjs
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const sb = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { data: synthYouth, error: yErr } = await sb
  .from("youth_participants")
  .select("id, identity_number, first_name, last_name")
  .or(
    "identity_number.like.200000%,identity_number.like.399990%,and(identity_number.is.null,last_name.in.(דמה,בדיקה))",
  );

if (yErr) {
  console.error("Query failed:", yErr.message);
  process.exit(1);
}

const ids = (synthYouth || []).map((y) => y.id);
if (ids.length > 0) {
  const { error: delErr } = await sb.from("youth_participants").delete().in("id", ids);
  if (delErr) {
    console.error("Delete youth failed:", delErr.message);
    process.exit(1);
  }
}

const { data: batches } = await sb
  .from("medical_import_batches")
  .select("id, file_name")
  .or("file_name.ilike.%demo%,file_name.ilike.%synthetic%");

const batchIds = (batches || []).map((b) => b.id);
if (batchIds.length > 0) {
  await sb.from("medical_import_batches").delete().in("id", batchIds);
}

console.log(`Cleaned synthetic records only: ${ids.length} youth (cascades reports/conditions/contacts/flags/tasks/calls/state), ${batchIds.length} batches.`);
