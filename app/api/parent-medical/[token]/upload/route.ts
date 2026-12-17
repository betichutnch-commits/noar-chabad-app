import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { createSupabaseServiceRoleClient } from "@/lib/supabaseService";
import { resolveParentFormAccess } from "@/lib/medical/parentForm/access";
import { recordInviteEvent } from "@/lib/medical/parentForm/inviteServer";

type RouteContext = { params: Promise<{ token: string }> };

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export async function POST(request: Request, { params }: RouteContext) {
  const { token } = await params;
  const admin = createSupabaseServiceRoleClient();
  if (!admin) {
    return NextResponse.json({ error: "שירות ההזמנות אינו מוגדר" }, { status: 503 });
  }

  const access = await resolveParentFormAccess({
    supabase: admin,
    token: decodeURIComponent(token),
    requireSessionForWrite: true,
  });
  if (!access.ok) {
    return NextResponse.json(
      {
        error: access.error,
        continuation_blocked: access.continuation_blocked,
        continuation_limit: access.continuation_limit,
      },
      { status: access.status || 403 },
    );
  }

  const form = await request.formData().catch(() => null);
  if (!form) {
    return NextResponse.json({ error: "בקשת העלאה לא תקינה" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "לא נבחר קובץ" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "הקובץ גדול מדי (עד 8MB)" }, { status: 400 });
  }
  const contentType = file.type || "application/octet-stream";
  if (!ALLOWED.has(contentType)) {
    return NextResponse.json(
      { error: "סוג קובץ לא נתמך — PDF או תמונה (JPG/PNG/WebP)" },
      { status: 400 },
    );
  }

  const ext =
    contentType === "application/pdf"
      ? "pdf"
      : contentType === "image/png"
        ? "png"
        : contentType === "image/webp"
          ? "webp"
          : "jpg";
  const id = randomBytes(8).toString("hex");
  // Path scoped to this invite only — never return a public/signed URL to the parent.
  const storage_path = `parent-form/${access.invite.id}/${id}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const { error: upErr } = await admin.storage.from("medical-files").upload(storage_path, buffer, {
    contentType,
    upsert: false,
  });
  if (upErr) {
    return NextResponse.json({ error: "העלאה נכשלה" }, { status: 400 });
  }

  await recordInviteEvent(admin, access.invite.id, "attachment_uploaded", {
    size: file.size,
    content_type: contentType,
  });

  return NextResponse.json({
    ok: true,
    attachment: {
      id,
      file_name: file.name,
      storage_path,
      size: file.size,
      content_type: contentType,
    },
    // Explicit: no download URL.
    public_url: null,
  });
}
