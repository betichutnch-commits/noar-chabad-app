import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { canEditMedicalCase, hasAnyMedicalAccess } from "@/lib/medical/grants";
import { isMedicalDatabasePersistenceEnabled } from "@/lib/medical/persistence";
import { normalizeBranchKey } from "@/lib/medical/normalize";

/**
 * Create a minimal youth case (no prior medical import required) for inviting a parent form.
 */
export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isUserApprovedForAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const grants = await loadMedicalGrantsForUser(user);
  if (!hasAnyMedicalAccess(grants)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!isMedicalDatabasePersistenceEnabled()) {
    return NextResponse.json({ error: "שמירה למסד כבויה" }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const first_name = String(body?.first_name || "").trim();
  const last_name = String(body?.last_name || "").trim();
  const department = String(body?.department || "").trim() || "כללי";
  const branch_raw = String(body?.branch_raw || "").trim();
  const grade = String(body?.grade || "").trim() || null;

  if (!first_name || !last_name) {
    return NextResponse.json({ error: "נדרשים שם פרטי ושם משפחה" }, { status: 400 });
  }

  const scope = {
    department,
    branch_key: normalizeBranchKey(branch_raw) || null,
  };
  const canCreate =
    canEditMedicalCase(grants, scope) ||
    canEditMedicalCase(grants, null) ||
    grants.some((g) => g.capability === "intake");
  if (!canCreate) {
    return NextResponse.json({ error: "אין הרשאת קליטה ליצירת חניך" }, { status: 403 });
  }

  const { data: youth, error: youthErr } = await supabase
    .from("youth_participants")
    .insert({
      first_name,
      last_name,
      identity_number: null,
      identity_match_status: "needs_review",
      identity_review_notes: "חניך נוצר ידנית להזמנת שאלון — ללא ת.ז. בינתיים",
    })
    .select("id, first_name, last_name")
    .single();

  if (youthErr || !youth) {
    return NextResponse.json({ error: youthErr?.message || "יצירת חניך נכשלה" }, { status: 400 });
  }

  await supabase.from("youth_affiliations").insert({
    youth_id: youth.id,
    department,
    branch_raw: branch_raw || "",
    branch_key: normalizeBranchKey(branch_raw),
    grade,
    period_label: null,
    is_active: true,
  });

  await supabase.from("medical_case_state").upsert({
    youth_id: youth.id,
    treatment_status: "new",
    freshness_status: "not_verified",
    share_status: "unclear",
    updated_at: new Date().toISOString(),
  });

  return NextResponse.json({
    ok: true,
    youth_id: youth.id,
    href: `/medical/youth/${youth.id}`,
    first_name: youth.first_name,
    last_name: youth.last_name,
  });
}
