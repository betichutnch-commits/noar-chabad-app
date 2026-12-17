import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { isUserApprovedForAppAccess } from "@/lib/accountApproval";
import { loadMedicalGrantsForUser } from "@/lib/medical/serverAccess";
import { isMedicalDemoMode } from "@/lib/medical/access";
import { canRunMedicalImport } from "@/lib/medical/import/auth";
import { parseWorkbookBuffer } from "@/lib/medical/import/parseWorkbook";
import { autoMapColumns } from "@/lib/medical/import/mapping";
import { MEDICAL_IMPORT_FIELDS } from "@/lib/medical/import/fields";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isUserApprovedForAppAccess(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const grants = await loadMedicalGrantsForUser(user);
  if (!canRunMedicalImport(grants)) {
    return NextResponse.json({ error: "Forbidden — נדרשת הרשאת intake" }, { status: 403 });
  }

  // Outside demo: accept parse for future DB path, but refuse claiming persistence.
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "חסר קובץ" }, { status: 400 });
  }

  const name = file.name || "upload.xlsx";
  if (!/\.(xlsx|xls|csv)$/i.test(name)) {
    return NextResponse.json({ error: "יש להעלות Excel או CSV" }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const parsed = parseWorkbookBuffer(buffer, name);
  const sheets = parsed.sheets.map((sheet) => ({
    name: sheet.name,
    columns: sheet.columns,
    headers: sheet.columns.map((c) => c.header_display),
    rowCount: sheet.rows.length,
    sampleRows: sheet.rows.slice(0, 5),
    suggestedMapping: autoMapColumns(sheet.columns),
    // Full rows kept server-side only in this response for wizard (demo sizes are small).
    // Keys are stable `c{index}::{header_raw}` — never collide on duplicate headers.
    rows: sheet.rows,
  }));

  return NextResponse.json({
    fileName: parsed.fileName,
    sheets,
    fields: MEDICAL_IMPORT_FIELDS,
    demoMode: isMedicalDemoMode(),
    persistence: isMedicalDemoMode() ? "demo_memory" : "not_enabled",
  });
}
