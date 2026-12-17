import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { canViewFullCase, hasAnyMedicalAccess } from "@/lib/medical/grants";
import { MEDICAL_DEMO_CASES } from "@/lib/medical/demoData";
import { isMedicalDemoMode } from "@/lib/medical/access";
import { normalizeBranchKey, normalizeDepartmentKey } from "@/lib/medical/normalize";
import { mergeDemoCases } from "@/lib/medical/import/demoStore";
import { loadMedicalCasesFromDb } from "@/lib/medical/db/loadCase";
import {
  getMedicalPersistenceMode,
  isMedicalDatabasePersistenceEnabled,
} from "@/lib/medical/persistence";

export async function GET() {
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

  const persistence = getMedicalPersistenceMode();

  if (isMedicalDatabasePersistenceEnabled()) {
    const cases = (await loadMedicalCasesFromDb(supabase)).filter((item) => {
      const scope = {
        department: normalizeDepartmentKey(item.department),
        branch_key: normalizeBranchKey(item.branch_raw),
      };
      return canViewFullCase(grants, scope);
    });
    return NextResponse.json({ cases, demo: false, persistence });
  }

  if (!isMedicalDemoMode()) {
    return NextResponse.json({
      cases: [],
      demo: false,
      persistence,
      message: "מצב דמה כבוי ושמירת מסד כבויה — אין נתונים להצגה",
    });
  }

  const cases = mergeDemoCases(MEDICAL_DEMO_CASES)
    .filter((item) => item.youth_id !== "demo-youth-ai")
    .filter((item) => {
      const scope = {
        department: normalizeDepartmentKey(item.department),
        branch_key: normalizeBranchKey(item.branch_raw),
      };
      return canViewFullCase(grants, scope);
    });

  return NextResponse.json({ cases, demo: true, persistence });
}
