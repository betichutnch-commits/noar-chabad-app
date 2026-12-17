import { MEDICAL_DEMO_GRANTS } from "@/lib/medical/demoData";
import type { MedicalUserGrant } from "@/lib/medical/types";

/**
 * Demo mode is server-authoritative only.
 * NEXT_PUBLIC_* may show a banner in the browser but MUST NOT grant capabilities.
 *
 * Enabled only when:
 * - MEDICAL_DEMO_MODE=1 (server env), AND
 * - runtime is not production (NODE_ENV !== "production" and VERCEL_ENV is not "production")
 */
export function isMedicalDemoMode(): boolean {
  if (process.env.MEDICAL_DEMO_MODE !== "1") return false;
  if (process.env.NODE_ENV === "production" && process.env.VERCEL_ENV === "production") {
    return false;
  }
  // Vercel production deploy always has VERCEL_ENV=production
  if (process.env.VERCEL_ENV === "production") return false;
  // Local `next start` / mistaken prod NODE_ENV without VERCEL_ENV
  if (process.env.NODE_ENV === "production" && !process.env.VERCEL_ENV) return false;
  return true;
}

/** UI-only hint (safe to expose). Never used for authorization. */
export function isMedicalDemoModeUiHint(): boolean {
  return process.env.NEXT_PUBLIC_MEDICAL_DEMO_MODE === "1";
}

function parseIdList(raw: string | undefined): Set<string> {
  return new Set(
    String(raw || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

/**
 * Explicit demo grant mapping via **server-only** env (comma-separated auth user ids).
 * Never reads NEXT_PUBLIC_* for grant authority.
 */
export function resolveDemoGrantsForUser(userId: string | null | undefined): MedicalUserGrant[] {
  if (!userId) return [];
  if (!isMedicalDemoMode()) return [];

  const intakeIds = parseIdList(process.env.MEDICAL_DEMO_INTAKE_USER_IDS);
  const adminIds = parseIdList(process.env.MEDICAL_DEMO_ADMIN_USER_IDS);
  const cardIds = parseIdList(process.env.MEDICAL_DEMO_CARD_USER_IDS);

  const out: MedicalUserGrant[] = [];
  if (intakeIds.has(userId)) {
    out.push(
      ...MEDICAL_DEMO_GRANTS.filter((g) => g.user_id === "demo-medical-intake").map((g, i) => ({
        ...g,
        id: `${g.id}-${userId}-${i}`,
        user_id: userId,
      })),
    );
  }
  if (adminIds.has(userId)) {
    out.push(
      ...MEDICAL_DEMO_GRANTS.filter((g) => g.user_id === "demo-medical-admin").map((g, i) => ({
        ...g,
        id: `${g.id}-${userId}-${i}`,
        user_id: userId,
      })),
    );
  }
  if (cardIds.has(userId)) {
    out.push(
      ...MEDICAL_DEMO_GRANTS.filter((g) => g.user_id === "demo-medical-card-viewer").map((g, i) => ({
        ...g,
        id: `${g.id}-${userId}-${i}`,
        user_id: userId,
      })),
    );
  }
  return out;
}
