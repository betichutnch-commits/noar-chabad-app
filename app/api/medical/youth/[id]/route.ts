import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { canViewFullCase, canViewStaffCard, hasAnyMedicalAccess } from "@/lib/medical/grants";
import { isMedicalDemoMode } from "@/lib/medical/access";
import { resolveDemoYouthFile } from "@/lib/medical/import/demoStore";
import { loadMedicalYouthFileFromDb } from "@/lib/medical/db/loadCase";
import {
  getMedicalPersistenceMode,
  isMedicalDatabasePersistenceEnabled,
} from "@/lib/medical/persistence";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id: youthId } = await params;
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
  const useDatabase = isMedicalDatabasePersistenceEnabled();
  if (!useDatabase && !isMedicalDemoMode()) {
    return NextResponse.json(
      {
        error: "מצב דמה כבוי ושמירת מסד כבויה — אין נתיב קריאה",
        demo: false,
        persistence,
      },
      { status: 503 },
    );
  }

  if (youthId === "demo-youth-ai") {
    return NextResponse.json(
      { error: "תיק הדגמת AI מושהה מהממשק הרגיל" },
      { status: 404 },
    );
  }

  const file = useDatabase
    ? await loadMedicalYouthFileFromDb(supabase, youthId)
    : resolveDemoYouthFile(youthId);

  if (!file) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const active = file.affiliations.find((a) => a.is_active) || null;
  const scope = active
    ? { department: active.department, branch_key: active.branch_key }
    : { department: null, branch_key: null };

  if (canViewFullCase(grants, scope)) {
    return NextResponse.json({
      file,
      demo: !useDatabase,
      persistence,
      view: "full_case",
    });
  }

  if (canViewStaffCard(grants, scope)) {
    return NextResponse.json({
      demo: !useDatabase,
      persistence,
      view: "staff_card",
      youth_id: youthId,
      first_name: file.first_name,
      last_name: file.last_name,
      staff_card: {
        conditions_summary: file.conditions.map((c) => ({
          kind: c.condition_kind,
          description: c.description_raw,
          life_threatening: c.life_threatening,
          equipment_needed: c.equipment_needed,
        })),
        contacts_for_emergency: file.contacts
          .filter((c) => !c.needs_review)
          .map((c) => ({ name: c.name, phone: c.phone, relation: c.relation })),
      },
    });
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}
