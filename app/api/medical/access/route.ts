import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { canManageGrants, hasAnyMedicalAccess } from "@/lib/medical/grants";
import { isMedicalDemoMode } from "@/lib/medical/access";
import { getMedicalPersistenceMode } from "@/lib/medical/persistence";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !isUserApprovedForAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const grants = await loadMedicalGrantsForUser(user);
  const ok = hasAnyMedicalAccess(grants);

  return NextResponse.json({
    ok,
    /** Auth user id — safe for the signed-in user to copy into MEDICAL_DEMO_*_USER_IDS locally. */
    userId: user.id,
    demoMode: isMedicalDemoMode(),
    persistence: getMedicalPersistenceMode(),
    capabilities: {
      manage_grants: canManageGrants(grants),
      view_full_case: grants.some((g) =>
        ["intake", "approve", "view_full_case"].includes(g.capability),
      ),
      view_staff_card: grants.some((g) =>
        ["intake", "approve", "view_full_case", "view_staff_card"].includes(g.capability),
      ),
      intake: grants.some((g) => g.capability === "intake"),
      approve: grants.some((g) => g.capability === "approve"),
    },
  });
}
