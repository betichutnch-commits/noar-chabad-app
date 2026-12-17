import { normalizeBranchKey, normalizeDepartmentKey } from "@/lib/medical/normalize";
import type { MedicalCapability, MedicalScopeType, MedicalUserGrant } from "@/lib/medical/types";

export type ActiveYouthScope = {
  department: string | null;
  branch_key: string | null;
};

export function assertGrantScopeShape(input: {
  scope_type: MedicalScopeType;
  department?: string | null;
  branch_raw?: string | null;
}): { ok: true; department: string | null; branch_raw: string | null; branch_key: string | null } | { ok: false; error: string } {
  const department = normalizeDepartmentKey(input.department);
  const branch_raw = String(input.branch_raw || "").trim() || null;
  const branch_key = normalizeBranchKey(branch_raw);

  if (input.scope_type === "all") {
    if (department || branch_raw) {
      return { ok: false, error: "היקף «הכל» לא כולל מחלקה או סניף" };
    }
    return { ok: true, department: null, branch_raw: null, branch_key: null };
  }

  if (input.scope_type === "department") {
    if (!department) return { ok: false, error: "היקף מחלקה דורש מחלקה" };
    if (branch_raw) return { ok: false, error: "היקף מחלקה לא כולל סניף" };
    return { ok: true, department, branch_raw: null, branch_key: null };
  }

  // branch scope MUST include department
  if (!department) return { ok: false, error: "היקף סניף חייב לכלול מחלקה" };
  if (!branch_raw || !branch_key) return { ok: false, error: "היקף סניף דורש שם סניף" };
  return { ok: true, department, branch_raw, branch_key };
}

export function grantMatchesScope(
  grant: MedicalUserGrant,
  scope: ActiveYouthScope | null,
): boolean {
  if (grant.scope_type === "all") return true;

  // No clear active affiliation → only "all" grants apply (never broaden).
  if (!scope?.department) return false;

  const dept = normalizeDepartmentKey(scope.department);
  const grantDept = normalizeDepartmentKey(grant.department);
  if (!dept || !grantDept || dept !== grantDept) return false;

  if (grant.scope_type === "department") return true;

  if (grant.scope_type === "branch") {
    if (!scope.branch_key || !grant.branch_key) return false;
    return scope.branch_key === grant.branch_key;
  }

  return false;
}

export function hasCapability(
  grants: MedicalUserGrant[],
  capability: MedicalCapability,
  scope: ActiveYouthScope | null = null,
): boolean {
  return grants.some((g) => g.capability === capability && grantMatchesScope(g, scope));
}

export function hasAnyMedicalAccess(grants: MedicalUserGrant[]): boolean {
  return grants.length > 0;
}

/** manage_grants alone does not imply content viewing. */
export function canViewFullCase(grants: MedicalUserGrant[], scope: ActiveYouthScope | null): boolean {
  return (
    hasCapability(grants, "view_full_case", scope) ||
    hasCapability(grants, "intake", scope) ||
    hasCapability(grants, "approve", scope)
  );
}

export function canViewStaffCard(grants: MedicalUserGrant[], scope: ActiveYouthScope | null): boolean {
  return canViewFullCase(grants, scope) || hasCapability(grants, "view_staff_card", scope);
}

/**
 * Case editing is the scoped `intake` grant.
 * `view_full_case` alone is not a write permission.
 */
export function canEditMedicalCase(grants: MedicalUserGrant[], scope: ActiveYouthScope | null): boolean {
  return hasCapability(grants, "intake", scope);
}

export function canManageGrants(grants: MedicalUserGrant[]): boolean {
  // manage_grants is not youth-scoped for the "do I administer grants?" check.
  return grants.some((g) => g.capability === "manage_grants");
}

/**
 * A grant manager may only assign capabilities/scopes within their own authority.
 * They cannot self-elevate beyond what they already hold for manage_grants scope.
 */
export function canAssignGrant(params: {
  actorGrants: MedicalUserGrant[];
  targetUserId: string;
  actorUserId: string;
  capability: MedicalCapability;
  scope_type: MedicalScopeType;
  department?: string | null;
  branch_raw?: string | null;
}): { ok: true } | { ok: false; error: string } {
  if (!canManageGrants(params.actorGrants)) {
    return { ok: false, error: "אין הרשאת ניהול grants" };
  }

  // No self-grants of any capability (RLS mirrors this).
  if (params.targetUserId === params.actorUserId) {
    return { ok: false, error: "אין להעניק הרשאה לעצמך" };
  }

  const shape = assertGrantScopeShape({
    scope_type: params.scope_type,
    department: params.department,
    branch_raw: params.branch_raw,
  });
  if (!shape.ok) return shape;

  const actorManageScopes = params.actorGrants.filter((g) => g.capability === "manage_grants");
  const covered = actorManageScopes.some((g) => {
    if (g.scope_type === "all") return true;
    if (params.scope_type === "all") return false;
    if (g.scope_type === "department") {
      return (
        normalizeDepartmentKey(g.department) === shape.department &&
        (params.scope_type === "department" || params.scope_type === "branch")
      );
    }
    if (g.scope_type === "branch") {
      return (
        params.scope_type === "branch" &&
        normalizeDepartmentKey(g.department) === shape.department &&
        g.branch_key === shape.branch_key
      );
    }
    return false;
  });

  if (!covered) {
    return { ok: false, error: "אין סמכות להעניק הרשאה מחוץ להיקף שלך" };
  }

  return { ok: true };
}
