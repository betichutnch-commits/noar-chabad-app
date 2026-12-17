import type { MedicalUserGrant } from "@/lib/medical/types";

/** Import requires an explicit intake grant (any scope). */
export function canRunMedicalImport(grants: MedicalUserGrant[]): boolean {
  return grants.some((g) => g.capability === "intake");
}
