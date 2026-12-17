import { createHash, randomBytes } from "crypto";
import { resolveParentInviteAppOrigin } from "@/lib/medical/parentForm/appOrigin";

/** Opaque URL token — never includes youth id, identity number, or medical data. */
export function generateParentInviteToken(): string {
  return randomBytes(24).toString("base64url");
}

export function hashParentInviteToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function parentFormPublicPath(token: string): string {
  return `/parent-medical/${encodeURIComponent(token)}`;
}

export function parentFormPublicUrl(token: string, appOrigin?: string): string {
  const path = parentFormPublicPath(token);
  const origin = resolveParentInviteAppOrigin(appOrigin);
  return origin ? `${origin}${path}` : path;
}
