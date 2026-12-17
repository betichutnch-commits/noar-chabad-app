import { NextResponse } from "next/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabaseService";
import { resolveParentFormAccess } from "@/lib/medical/parentForm/access";
import { asParentFormAnswers } from "@/lib/medical/parentForm/inviteServer";
import { validateParentFormAnswers } from "@/lib/medical/parentForm/validate";
import { submitParentFormAnswers } from "@/lib/medical/parentForm/submit";
import {
  PARENT_INVITE_STATUS_LABELS,
  sanitizeParentFormAnswers,
} from "@/lib/medical/parentForm/types";

type RouteContext = { params: Promise<{ token: string }> };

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
    allowFinalizedForIdempotentSubmit: true,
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

  const body = await request.json().catch(() => ({}));
  const answers = sanitizeParentFormAnswers(asParentFormAnswers(body?.answers));
  const validation = validateParentFormAnswers(answers);
  if (!validation.ok) {
    return NextResponse.json(
      { error: "חסרים פרטים לשליחה", errors: validation.errors },
      { status: 400 },
    );
  }

  try {
    const result = await submitParentFormAnswers({
      supabase: admin,
      invite: access.invite,
      sessionHash: access.sessionHash,
      answers,
    });

    return NextResponse.json({
      ok: true,
      status: result.status,
      status_label: PARENT_INVITE_STATUS_LABELS[result.status],
      report_id: result.reportId,
      needs_completion: result.needsCompletion,
      completion_hints: result.completionHints,
      already_finalized: Boolean(result.alreadyFinalized),
      message: result.needsCompletion
        ? "השאלון נשלח. חלק מהשדות סומנו לבירור — הצוות ימשיך את ההשלמה. המסמך לא פורסם אוטומטית."
        : "השאלון נשלח בהצלחה. הצוות יבדוק את הטיוטה לפני פרסום. המסמך לא פורסם אוטומטית.",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "שליחת השאלון נכשלה" },
      { status: 400 },
    );
  }
}
