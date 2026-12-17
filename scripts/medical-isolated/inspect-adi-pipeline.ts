/**
 * Inspect Adi Shemesh (synthetic full questionnaire) pipeline state.
 * Usage: npx tsx --env-file=.env.local scripts/medical-isolated/inspect-adi-pipeline.ts
 */
import { createClient } from "@supabase/supabase-js";

const YOUTH_ID = process.env.ADI_YOUTH_ID || "9357265b-0521-4662-a84f-ceb87edc4dcb";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase env");

  const admin = createClient(url, key, { auth: { persistSession: false } });

  const { data: youth, error: yErr } = await admin
    .from("youth_participants")
    .select("id, first_name, last_name, identity_number")
    .eq("id", YOUTH_ID)
    .maybeSingle();
  if (yErr) throw yErr;
  console.log("YOUTH", JSON.stringify(youth));

  if (!youth) {
    const { data: byName } = await admin
      .from("youth_participants")
      .select("id, first_name, last_name, identity_number")
      .ilike("first_name", "%עדי%")
      .ilike("last_name", "%שמש%");
    console.log("BY_NAME", JSON.stringify(byName, null, 2));
  }

  const { data: reports, error: rErr } = await admin
    .from("medical_parent_reports")
    .select(
      "id, source_label, parent_filled_at, filler_name, raw_answers, consent_share_status",
    )
    .eq("youth_id", YOUTH_ID)
    .order("created_at", { ascending: false });
  if (rErr) throw rErr;
  console.log(
    "REPORTS",
    JSON.stringify(
      (reports || []).map((r) => ({
        id: r.id,
        source: r.source_label,
        at: r.parent_filled_at,
        keys: Object.keys(r.raw_answers || {}).length,
        sampleKeys: Object.keys(r.raw_answers || {}).slice(0, 5),
      })),
      null,
      2,
    ),
  );

  if (reports?.[0]?.raw_answers) {
    console.log("RAW_ANSWERS", JSON.stringify(reports[0].raw_answers, null, 2));
  }

  const { data: conds, error: cErr } = await admin
    .from("medical_conditions")
    .select(
      "id, condition_kind, description_raw, triggers_raw, exposure_raw, exposure_modes, past_reactions_raw, past_events_background, prevention_and_equipment, life_threatening, equipment_needed, brings_own_equipment, school_aide, recognizes_symptoms, notes_raw, updated_by, updated_at, provenance, risk_determination_source, symptom_instructions",
    )
    .eq("youth_id", YOUTH_ID);
  if (cErr) throw cErr;
  console.log("CONDITIONS", JSON.stringify(conds, null, 2));

  const { data: versions, error: vErr } = await admin
    .from("medical_approved_versions")
    .select("id, approved_at, created_at, version_number, snapshot")
    .eq("youth_id", YOUTH_ID);
  if (vErr) console.log("VERSIONS_ERR", vErr.message);
  else
    console.log(
      "VERSIONS",
      JSON.stringify(
        (versions || []).map((v) => ({
          id: v.id,
          approved_at: v.approved_at,
          version_number: v.version_number,
          conditionCount: Array.isArray((v.snapshot as { conditions?: unknown[] })?.conditions)
            ? (v.snapshot as { conditions: unknown[] }).conditions.length
            : null,
        })),
        null,
        2,
      ),
    );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
