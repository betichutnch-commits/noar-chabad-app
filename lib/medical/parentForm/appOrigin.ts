/** Resolve public app origin for parent-invite links. */

function isLocalhostOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    return u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "::1";
  } catch {
    return /localhost|127\.0\.0\.1/i.test(origin);
  }
}

function isProductionRuntime(): boolean {
  if (process.env.VERCEL_ENV === "production") return true;
  if (process.env.NODE_ENV === "production" && process.env.VERCEL_ENV !== "preview") {
    return true;
  }
  return false;
}

function resolveConfiguredOrigin(appOrigin?: string | null): string {
  return String(appOrigin || process.env.NEXT_PUBLIC_APP_URL || "")
    .trim()
    .replace(/\/$/, "");
}

/** On Vercel Preview, use this deployment host so invites stay on Preview (not production). */
function resolvePreviewDeploymentOrigin(): string {
  if (process.env.VERCEL_ENV !== "preview") return "";
  const host = String(process.env.VERCEL_URL || "")
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
  if (!host || isLocalhostOrigin(`https://${host}`)) return "";
  return `https://${host}`;
}

/**
 * Returns a trimmed origin, or throws a clear configuration error in production
 * when the base URL is missing or points at localhost.
 */
export function resolveParentInviteAppOrigin(appOrigin?: string | null): string {
  const previewOrigin = resolvePreviewDeploymentOrigin();
  if (previewOrigin) return previewOrigin;

  const origin = resolveConfiguredOrigin(appOrigin);

  if (isProductionRuntime()) {
    if (!origin) {
      throw new Error(
        "הגדרת NEXT_PUBLIC_APP_URL חסרה — לא ניתן ליצור קישור הזמנת הורה בסביבת ייצור",
      );
    }
    if (isLocalhostOrigin(origin)) {
      throw new Error(
        "NEXT_PUBLIC_APP_URL מצביע ל־localhost — הגדירו את כתובת האתר האמיתית לפני יצירת הזמנות בייצור",
      );
    }
  }

  return origin;
}
