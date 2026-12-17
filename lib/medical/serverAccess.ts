import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { hasAnyMedicalAccess } from "@/lib/medical/grants";
import { isMedicalDemoMode, resolveDemoGrantsForUser } from "@/lib/medical/access";
import { isMedicalDatabasePersistenceEnabled } from "@/lib/medical/persistence";
import type { MedicalUserGrant } from "@/lib/medical/types";

async function queryGrants(
  supabase: SupabaseClient,
  userId: string,
): Promise<MedicalUserGrant[]> {
  try {
    const { data, error } = await supabase
      .from("medical_user_grants")
      .select("id, user_id, capability, scope_type, department, branch_raw, branch_key")
      .eq("user_id", userId);

    if (error || !data) return [];
    return data as MedicalUserGrant[];
  } catch {
    // Tables may not exist yet — trips / login must keep working.
    return [];
  }
}

/** Where capability grants are loaded from for the current env. */
export function medicalGrantsAuthority(): "database" | "demo_allowlist" {
  // Database persistence never consults MEDICAL_DEMO_* allowlists.
  if (isMedicalDatabasePersistenceEnabled()) return "database";
  if (isMedicalDemoMode()) return "demo_allowlist";
  return "database";
}

/**
 * Grant authority:
 * - database persistence → ONLY `medical_user_grants` (demo env allowlists never bypass)
 * - demo_memory + demo mode → in-memory demo grants from MEDICAL_DEMO_*_USER_IDS
 * - otherwise → DB grants (empty if tables missing)
 */
export async function loadMedicalGrantsForUser(
  user: User,
  supabaseClient?: SupabaseClient,
): Promise<MedicalUserGrant[]> {
  if (medicalGrantsAuthority() === "demo_allowlist") {
    return resolveDemoGrantsForUser(user.id);
  }

  const supabase = supabaseClient ?? (await createSupabaseServerClient());
  return queryGrants(supabase, user.id);
}

export async function userHasMedicalModuleAccess(
  user: User | null,
  supabaseClient?: SupabaseClient,
): Promise<boolean> {
  if (!user) return false;
  const grants = await loadMedicalGrantsForUser(user, supabaseClient);
  return hasAnyMedicalAccess(grants);
}
