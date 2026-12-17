import { describe, expect, it } from "vitest";
import {
  assertGrantScopeShape,
  canAssignGrant,
  canManageGrants,
  canViewFullCase,
  canViewStaffCard,
  grantMatchesScope,
  hasAnyMedicalAccess,
} from "@/lib/medical/grants";
import { decideReportDedupe, hashReportContent } from "@/lib/medical/dedupe";
import { resolveYouthIdentityMatch } from "@/lib/medical/identity";
import { prepareApproveAndPublish, staffCardFromApprovedVersion } from "@/lib/medical/approveVersion";
import { normalizeBranchKey } from "@/lib/medical/normalize";
import type { MedicalUserGrant } from "@/lib/medical/types";

const grant = (partial: Partial<MedicalUserGrant> & Pick<MedicalUserGrant, "capability" | "scope_type">): MedicalUserGrant => ({
  id: partial.id || "g1",
  user_id: partial.user_id || "u1",
  capability: partial.capability,
  scope_type: partial.scope_type,
  department: partial.department ?? null,
  branch_raw: partial.branch_raw ?? null,
  branch_key: partial.branch_key ?? null,
});

describe("medical grant scopes", () => {
  it("requires department for branch scope", () => {
    const bad = assertGrantScopeShape({
      scope_type: "branch",
      department: null,
      branch_raw: "לוד",
    });
    expect(bad.ok).toBe(false);

    const good = assertGrantScopeShape({
      scope_type: "branch",
      department: "בת מלך",
      branch_raw: "לוד",
    });
    expect(good.ok).toBe(true);
    if (good.ok) expect(good.branch_key).toBe(normalizeBranchKey("לוד"));
  });

  it("does not match youth without active affiliation unless grant is all", () => {
    const deptGrant = grant({
      capability: "view_staff_card",
      scope_type: "department",
      department: "בת מלך",
    });
    expect(grantMatchesScope(deptGrant, null)).toBe(false);
    expect(grantMatchesScope(deptGrant, { department: null, branch_key: null })).toBe(false);

    const allGrant = grant({ capability: "view_staff_card", scope_type: "all" });
    expect(grantMatchesScope(allGrant, null)).toBe(true);
  });

  it("does not treat historical branch as access via active scope mismatch", () => {
    const branchGrant = grant({
      capability: "view_staff_card",
      scope_type: "branch",
      department: "בת מלך",
      branch_raw: "רחובות",
      branch_key: normalizeBranchKey("רחובות"),
    });
    // Active affiliation is Kfar Chabad — Rehovot historical grant must not match
    expect(
      grantMatchesScope(branchGrant, {
        department: "בת מלך",
        branch_key: normalizeBranchKey("כפר חב״ד"),
      }),
    ).toBe(false);
  });

  it("keeps spelling variants as separate branch keys (no auto-merge)", () => {
    expect(normalizeBranchKey("כפר חב״ד")).not.toBe(normalizeBranchKey("כפר חבד"));
  });

  it("trip roles are irrelevant — empty grants mean no access", () => {
    expect(hasAnyMedicalAccess([])).toBe(false);
    expect(canViewFullCase([], { department: "בת מלך", branch_key: "x" })).toBe(false);
  });

  it("manage_grants alone does not grant case viewing", () => {
    const grants = [grant({ capability: "manage_grants", scope_type: "all" })];
    expect(canManageGrants(grants)).toBe(true);
    expect(canViewFullCase(grants, { department: "בת מלך", branch_key: null })).toBe(false);
    expect(canViewStaffCard(grants, { department: "בת מלך", branch_key: null })).toBe(false);
  });

  it("blocks any self-grant and out-of-scope assignments", () => {
    const actor = [
      grant({
        user_id: "admin",
        capability: "manage_grants",
        scope_type: "department",
        department: "בת מלך",
      }),
    ];
    expect(
      canAssignGrant({
        actorGrants: actor,
        actorUserId: "admin",
        targetUserId: "admin",
        capability: "manage_grants",
        scope_type: "all",
      }).ok,
    ).toBe(false);

    expect(
      canAssignGrant({
        actorGrants: actor,
        actorUserId: "admin",
        targetUserId: "admin",
        capability: "view_full_case",
        scope_type: "department",
        department: "בת מלך",
      }).ok,
    ).toBe(false);

    expect(
      canAssignGrant({
        actorGrants: actor,
        actorUserId: "admin",
        targetUserId: "other",
        capability: "intake",
        scope_type: "department",
        department: "תמים",
      }).ok,
    ).toBe(false);

    expect(
      canAssignGrant({
        actorGrants: actor,
        actorUserId: "admin",
        targetUserId: "other",
        capability: "intake",
        scope_type: "department",
        department: "בת מלך",
      }).ok,
    ).toBe(true);
  });

  it("card-only grant cannot view full case", () => {
    const grants = [
      grant({
        capability: "view_staff_card",
        scope_type: "branch",
        department: "בת מלך",
        branch_raw: "כפר חב״ד",
        branch_key: normalizeBranchKey("כפר חב״ד"),
      }),
    ];
    const scope = {
      department: "בת מלך",
      branch_key: normalizeBranchKey("כפר חב״ד"),
    };
    expect(canViewStaffCard(grants, scope)).toBe(true);
    expect(canViewFullCase(grants, scope)).toBe(false);
  });
});

describe("medical report dedupe", () => {
  it("skips exact content+source duplicate", async () => {
    const hash = await hashReportContent({
      raw_answers: { a: 1 },
      source_label: "import",
      parent_filled_at: "2024-01-01T00:00:00.000Z",
      identity_number: "200000001",
    });
    const decision = decideReportDedupe(
      {
        content_hash: hash,
        source_label: "import",
        parent_filled_at: "2024-01-01T00:00:00.000Z",
        identity_number: "200000001",
      },
      [
        {
          id: "r1",
          content_hash: hash,
          source_label: "import",
          parent_filled_at: "2024-01-01T00:00:00.000Z",
          identity_number: "200000001",
        },
      ],
    );
    expect(decision.action).toBe("skip_duplicate");
  });

  it("keeps both reports when same id+time but different content, and flags conflict", async () => {
    const hashA = await hashReportContent({ raw_answers: { x: 1 }, identity_number: "1", parent_filled_at: "t" });
    const hashB = await hashReportContent({ raw_answers: { x: 2 }, identity_number: "1", parent_filled_at: "t" });
    const decision = decideReportDedupe(
      {
        content_hash: hashB,
        identity_number: "1",
        parent_filled_at: "t",
        source_label: "import",
      },
      [
        {
          id: "r-a",
          content_hash: hashA,
          identity_number: "1",
          parent_filled_at: "t",
          source_label: "import",
        },
      ],
    );
    expect(decision.action).toBe("insert_and_flag_conflict");
  });
});

describe("youth identity matching", () => {
  it("matches on valid identity when names align", () => {
    const result = resolveYouthIdentityMatch(
      { identity_number: "200000001", first_name: "נועה", last_name: "כהן" },
      [{ id: "y1", identity_number: "200000001", first_name: "נועה", last_name: "כהן" }],
    );
    expect(result.status).toBe("match");
  });

  it("sends name conflicts to review without auto-update", () => {
    const result = resolveYouthIdentityMatch(
      { identity_number: "200000001", first_name: "נועה", last_name: "לוי" },
      [{ id: "y1", identity_number: "200000001", first_name: "נועה", last_name: "כהן" }],
    );
    expect(result.status).toBe("needs_review");
  });
});

describe("approve + publish atomicity", () => {
  it("rejects stale draft hash", () => {
    const result = prepareApproveAndPublish({
      youth_id: "y1",
      snapshot: { note: "a" },
      based_on_draft_hash: "aaa",
      current_draft_hash: "bbb",
      approved_by: "u1",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("STALE_DRAFT");
  });

  it("publishes card as pointer to approved version snapshot", () => {
    const result = prepareApproveAndPublish({
      youth_id: "y1",
      snapshot: { note: "approved-content" },
      based_on_draft_hash: "abc",
      current_draft_hash: "abc",
      approved_by: "u1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.staff_card.approved_version_id).toBe(result.version.id);
    const card = staffCardFromApprovedVersion(result.version);
    expect(card?.content).toEqual({ note: "approved-content" });
  });
});
