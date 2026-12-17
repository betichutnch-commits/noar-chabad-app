import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { isMedicalDemoMode } from "@/lib/medical/access";
import { isMedicalDatabasePersistenceEnabled } from "@/lib/medical/persistence";
import { canRunMedicalImport } from "@/lib/medical/import/auth";
import { buildSyntheticMedicalImportWorkbook } from "@/lib/medical/import/syntheticDemoFile";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isUserApprovedForAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Synthetic workbook only — allowed in demo_memory or isolated database persistence.
  if (!isMedicalDemoMode() && !isMedicalDatabasePersistenceEnabled()) {
    return NextResponse.json(
      { error: "קובץ דמה זמין במצב דמה או במסד בדיקה מבודד בלבד" },
      { status: 403 },
    );
  }
  const grants = await loadMedicalGrantsForUser(user);
  if (!canRunMedicalImport(grants)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const buffer = buildSyntheticMedicalImportWorkbook();
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="medical-import-demo.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
