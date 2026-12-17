import { isMedicalDemoMode } from "@/lib/medical/access";

export type MedicalPersistenceMode = "demo_memory" | "database";

/**
 * Persistence switch:
 * - default: in-memory demo store
 * - MEDICAL_PERSISTENCE=database: write via Supabase (requires medical migrations on target DB)
 *
 * Never silently write demo PHI to the org production DB: when demo mode is on,
 * database persistence is refused unless MEDICAL_ALLOW_DB_IN_DEMO=1 (isolated test only).
 *
 * Grant authority is separate: when this returns "database", MEDICAL_DEMO_* allowlists
 * must not grant capabilities (see medicalGrantsAuthority in serverAccess).
 */
export function getMedicalPersistenceMode(): MedicalPersistenceMode {
  if (process.env.MEDICAL_PERSISTENCE === "database") {
    if (isMedicalDemoMode() && process.env.MEDICAL_ALLOW_DB_IN_DEMO !== "1") {
      return "demo_memory";
    }
    return "database";
  }
  return "demo_memory";
}

export function isMedicalDatabasePersistenceEnabled(): boolean {
  return getMedicalPersistenceMode() === "database";
}

/** Guard: known production project ref must not receive medical migrations from agents. */
export function assertNotOrgProductionDatabase(url: string | null | undefined): {
  ok: true;
} | { ok: false; reason: string } {
  const raw = String(url || "");
  if (!raw) return { ok: false, reason: "חסר URL למסד" };
  if (raw.includes("ehndiifaaobawrnlcqld")) {
    return {
      ok: false,
      reason: "ה־URL מצביע לפרויקט הארגון הקיים — אסור להריץ כאן migrations רפואיים בלי אישור מפורש",
    };
  }
  return { ok: true };
}
