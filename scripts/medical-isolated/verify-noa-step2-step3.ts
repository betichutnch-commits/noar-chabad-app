/**
 * Reproduce step2 allergen edit → DB → draft title for נועה ברקאי (synthetic).
 * Does NOT mutate medical_parent_reports / raw_answers.
 *
 * Usage: npx tsx --env-file=.env.local scripts/medical-isolated/verify-noa-step2-step3.ts
 */
import { createClient } from "@supabase/supabase-js";
import { syncDescriptionRawForSave } from "@/lib/medical/conditionDisplay";
import { buildConditionDisplayTitle } from "@/lib/medical/conditionDisplay";
import { staffCardSnapshotToSheetData } from "@/components/medical/MedicalPreparationSheet";

const YOUTH_ID = "ca05643b-dbc2-40be-ad85-2e70470f9ecc";
const NEW_ALLERGEN = "מנגו (בדיקת שמירה)";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase env");
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const { data: youthBefore } = await admin
    .from("youth_participants")
    .select("id, first_name, last_name, draft_revision")
    .eq("id", YOUTH_ID)
    .single();
  if (!youthBefore) throw new Error("youth not found");

  const { data: allergy } = await admin
    .from("medical_conditions")
    .select("*")
    .eq("youth_id", YOUTH_ID)
    .eq("condition_kind", "allergy")
    .maybeSingle();
  if (!allergy) throw new Error("allergy condition missing");

  const { data: approvedBefore } = await admin
    .from("medical_approved_versions")
    .select("id, version_number, snapshot, approved_at")
    .eq("youth_id", YOUTH_ID);
  const approvedCountBefore = approvedBefore?.length || 0;

  const prevTriggers = allergy.triggers_raw;
  const prevDesc = allergy.description_raw;
  const prevRev = youthBefore.draft_revision;

  const nextDesc = syncDescriptionRawForSave({
    condition_kind: "allergy",
    triggers_raw: NEW_ALLERGEN,
    current_description_raw: allergy.description_raw,
  });

  const { data: updated, error } = await admin
    .from("medical_conditions")
    .update({
      triggers_raw: NEW_ALLERGEN,
      description_raw: nextDesc,
      updated_at: new Date().toISOString(),
      // leave updated_by null in script (service role); UI path sets user id
    })
    .eq("id", allergy.id)
    .eq("youth_id", YOUTH_ID)
    .select("id, triggers_raw, description_raw")
    .single();
  if (error || !updated) throw new Error(error?.message || "update failed");

  const { data: youthAfter } = await admin
    .from("youth_participants")
    .select("draft_revision")
    .eq("id", YOUTH_ID)
    .single();

  // Simulate RPC snapshot fields used by sheet
  const sheet = staffCardSnapshotToSheetData({
    snapshot: {
      first_name: youthBefore.first_name,
      last_name: youthBefore.last_name,
      department: "בת מלך",
      branch_raw: "ראשון לציון",
      grade: "ט׳",
      freshness_status: "not_verified",
      share_status: "needs_review",
      conditions: [
        {
          id: updated.id,
          condition_kind: "allergy",
          description_raw: updated.description_raw,
          triggers_raw: updated.triggers_raw,
          life_threatening: allergy.life_threatening,
          exposure_modes: allergy.exposure_modes,
          past_events_background: allergy.past_events_background,
          prevention_and_equipment: allergy.prevention_and_equipment,
          equipment_needed: allergy.equipment_needed,
          brings_own_equipment: allergy.brings_own_equipment,
        },
      ],
      emergency_contacts: [],
    },
    approvedAt: new Date().toISOString(),
    versionId: `טיוטה-${youthAfter?.draft_revision}`,
    mode: "draft",
  });

  const title = buildConditionDisplayTitle({
    condition_kind: "allergy",
    description_raw: updated.description_raw,
    triggers_raw: updated.triggers_raw,
  });

  const { data: approvedAfter } = await admin
    .from("medical_approved_versions")
    .select("id")
    .eq("youth_id", YOUTH_ID);

  const ok =
    updated.triggers_raw === NEW_ALLERGEN &&
    updated.description_raw === `אלרגיה ל${NEW_ALLERGEN}` &&
    sheet.sensitivities[0].title.includes(NEW_ALLERGEN) &&
    title.includes(NEW_ALLERGEN) &&
    Number(youthAfter?.draft_revision) > Number(prevRev) &&
    (approvedAfter?.length || 0) === approvedCountBefore;

  console.log(
    JSON.stringify(
      {
        ok,
        youth_id: YOUTH_ID,
        href: `/medical/youth/${YOUTH_ID}`,
        before: { triggers: prevTriggers, description: prevDesc, draft_revision: prevRev },
        after: {
          triggers: updated.triggers_raw,
          description: updated.description_raw,
          draft_revision: youthAfter?.draft_revision,
          sheet_title: sheet.sensitivities[0].title,
        },
        approved_versions_unchanged: approvedCountBefore === (approvedAfter?.length || 0),
      },
      null,
      2,
    ),
  );

  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
