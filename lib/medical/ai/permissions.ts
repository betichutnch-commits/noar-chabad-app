import { canEditMedicalCase, canViewFullCase, type ActiveYouthScope } from "@/lib/medical/grants";
import type { MedicalUserGrant } from "@/lib/medical/types";

export function canViewAiSuggestions(
  grants: MedicalUserGrant[],
  scope: ActiveYouthScope | null,
): boolean {
  return canViewFullCase(grants, scope);
}

/** Create, accept, edit, and reject. view_full_case alone is not enough. */
export function canMutateAiSuggestions(
  grants: MedicalUserGrant[],
  scope: ActiveYouthScope | null,
): boolean {
  return canEditMedicalCase(grants, scope);
}
