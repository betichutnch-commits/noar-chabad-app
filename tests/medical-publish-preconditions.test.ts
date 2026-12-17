import { describe, expect, it } from "vitest";
import { publishReadyFile } from "@/lib/medical/publishTestFixtures";
import {
  buildStaffCardSnapshot,
  computePublishBlockers,
  isContactVerifiedForPublish,
  isValidPhoneForPublish,
} from "@/lib/medical/staffCard";
import type { MedicalYouthFile } from "@/lib/medical/types";

function makeBaseFile(overrides: Partial<MedicalYouthFile> = {}): MedicalYouthFile {
  return publishReadyFile({
    youth_id: "y-test-1",
    first_name: "יעל",
    last_name: "לוי",
    identity_number: "999999999",
    ...overrides,
  });
}

describe("Medical publish preconditions", () => {
  it("allows publish (0 blockers) when all preconditions are met", () => {
    const blockers = computePublishBlockers(makeBaseFile());
    expect(blockers).toEqual([]);
  });

  it("blocks when share_status is not granted (unclear / not_granted / needs_review)", () => {
    for (const share_status of ["unclear", "not_granted", "needs_review"] as const) {
      const blockers = computePublishBlockers(makeBaseFile({ share_status }));
      expect(blockers.map((b) => b.code)).toContain("share_status_not_granted");
    }
  });

  it("blocks when freshness is not verified_with_parent or missing freshness_verified_at", () => {
    expect(
      computePublishBlockers(
        makeBaseFile({ freshness_status: "not_verified", freshness_verified_at: null }),
      ).map((b) => b.code),
    ).toContain("freshness_not_verified");

    expect(
      computePublishBlockers(
        makeBaseFile({ freshness_status: "needs_update", freshness_verified_at: "2026-12-01" }),
      ).map((b) => b.code),
    ).toContain("freshness_not_verified");

    // Status marked verified_with_parent without a documented date is still blocked
    expect(
      computePublishBlockers(
        makeBaseFile({ freshness_status: "verified_with_parent", freshness_verified_at: null }),
      ).map((b) => b.code),
    ).toContain("freshness_not_verified");
  });

  it("blocks when no contact is verified with parent with name, relation, and valid phone", () => {
    // Unverified contact
    expect(
      computePublishBlockers(
        makeBaseFile({
          contacts: [
            {
              id: "c1",
              name: "שרה",
              relation: "אם",
              phone: "050-1234567",
              needs_review: false,
              verified_with_parent: false,
            },
          ],
        }),
      ).map((b) => b.code),
    ).toContain("no_verified_contact");

    // Missing relation
    expect(
      computePublishBlockers(
        makeBaseFile({
          contacts: [
            {
              id: "c2",
              name: "שרה",
              relation: "",
              phone: "050-1234567",
              needs_review: false,
              verified_with_parent: true,
            },
          ],
        }),
      ).map((b) => b.code),
    ).toContain("no_verified_contact");

    // Invalid phone
    expect(
      computePublishBlockers(
        makeBaseFile({
          contacts: [
            {
              id: "c3",
              name: "שרה",
              relation: "אם",
              phone: "12345",
              needs_review: false,
              verified_with_parent: true,
            },
          ],
        }),
      ).map((b) => b.code),
    ).toContain("no_verified_contact");

    // needs_review = true
    expect(
      computePublishBlockers(
        makeBaseFile({
          contacts: [
            {
              id: "c4",
              name: "שרה",
              relation: "אם",
              phone: "050-1234567",
              needs_review: true,
              verified_with_parent: true,
            },
          ],
        }),
      ).map((b) => b.code),
    ).toContain("no_verified_contact");
  });

  it("blocks on open blocking flags, but ignores resolved flags and call_requested", () => {
    const withBlocking = computePublishBlockers(
      makeBaseFile({
        flags: [
          { id: "f1", code: "equipment_unclear", explanation: "לא ברור אם מביאה אפיפן", status: "open" },
        ],
      }),
    );
    expect(withBlocking.map((b) => b.code)).toContain("blocking_open_flags");
    expect(withBlocking.find((b) => b.code === "blocking_open_flags")?.flags).toHaveLength(1);

    const withResolvedAndCall = computePublishBlockers(
      makeBaseFile({
        flags: [
          {
            id: "f1",
            code: "equipment_unclear",
            explanation: "נפתר",
            status: "resolved",
            resolution_note: "אומת מול הורה בשיחה",
          },
          { id: "f2", code: "call_requested", explanation: "ההורה ביקש שיחה", status: "open" },
        ],
      }),
    );
    expect(withResolvedAndCall).toEqual([]);

    // Resolved without documented resolution still blocks (matches RPC).
    expect(
      computePublishBlockers(
        makeBaseFile({
          flags: [
            { id: "f3", code: "equipment_unclear", explanation: "נפתר", status: "resolved" },
          ],
        }),
      ).map((b) => b.code),
    ).toContain("blocking_open_flags");
  });

  it("excludes unverified contacts from the staff card snapshot", () => {
    const snap = buildStaffCardSnapshot(
      makeBaseFile({
        contacts: [
          {
            id: "c-unverified",
            name: "לא מאומת",
            relation: "אב",
            phone: "050-9999999",
            needs_review: false,
            verified_with_parent: false,
          },
          {
            id: "c-verified",
            name: "שרה לוי",
            relation: "אם",
            phone: "050-1234567",
            needs_review: false,
            verified_with_parent: true,
          },
        ],
      }),
    );
    expect(snap.emergency_contacts).toHaveLength(1);
    expect(snap.emergency_contacts[0].name).toBe("שרה לוי");
  });

  it("validates phone numbers cleanly", () => {
    expect(isValidPhoneForPublish("050-1234567")).toBe(true);
    expect(isValidPhoneForPublish("+972 52 123 4567")).toBe(true);
    expect(isValidPhoneForPublish("050-12")).toBe(false);
    expect(isValidPhoneForPublish("")).toBe(false);
    expect(
      isContactVerifiedForPublish({
        id: "x",
        name: "דנה",
        relation: "אם",
        phone: "052-7654321",
        needs_review: false,
        verified_with_parent: true,
      }),
    ).toBe(true);
  });
});
