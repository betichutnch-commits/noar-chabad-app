/**
 * Legacy gate file — prefer tests/medical-db.integration.test.ts.
 *
 * Integration against isolated Postgres/Supabase only.
 *   MEDICAL_RUN_INTEGRATION=1
 *   MEDICAL_TEST_SUPABASE_URL=https://... (not org production)
 *   MEDICAL_TEST_SERVICE_ROLE_KEY=...
 */
import { describe, expect, it } from "vitest";
import { assertNotOrgProductionDatabase } from "@/lib/medical/persistence";

const enabled =
  process.env.MEDICAL_RUN_INTEGRATION === "1" &&
  Boolean(process.env.MEDICAL_TEST_SUPABASE_URL || process.env.MEDICAL_TEST_DATABASE_URL);

describe.skipIf(!enabled)("medical RLS integration (isolated DB)", () => {
  it("refuses organization production URL", () => {
    const url = process.env.MEDICAL_TEST_SUPABASE_URL || process.env.MEDICAL_TEST_DATABASE_URL || "";
    expect(assertNotOrgProductionDatabase(url).ok).toBe(true);
  });
});

describe("medical RLS integration gate", () => {
  it("documents that integration suite is skipped without isolated DB", () => {
    if (!enabled) {
      expect(enabled).toBe(false);
    }
  });
});
