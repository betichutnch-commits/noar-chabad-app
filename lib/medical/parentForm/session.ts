import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { CONTINUATION_LIMIT_HE } from "@/lib/medical/parentForm/messages";

export { CONTINUATION_LIMIT_HE };

const COOKIE_PREFIX = "pm_sess_";

export function sessionCookieName(inviteId: string): string {
  return `${COOKIE_PREFIX}${inviteId.replace(/-/g, "").slice(0, 16)}`;
}

export function generateSessionSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function sessionSecretsMatch(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, "utf8");
    const bb = Buffer.from(b, "utf8");
    if (ba.length !== bb.length) return false;
    return timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

export async function readInviteSessionSecret(inviteId: string): Promise<string | null> {
  const jar = await cookies();
  const raw = jar.get(sessionCookieName(inviteId))?.value || "";
  return raw.trim() || null;
}

export async function writeInviteSessionCookie(params: {
  inviteId: string;
  secret: string;
  expiresAt: string;
}): Promise<void> {
  const jar = await cookies();
  const maxAge = Math.max(
    60,
    Math.floor((new Date(params.expiresAt).getTime() - Date.now()) / 1000),
  );
  jar.set(sessionCookieName(params.inviteId), params.secret, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    // Root path so both /parent-medical page and /api/parent-medical APIs receive it.
    path: "/",
    maxAge,
  });
}
