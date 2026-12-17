import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertNotOrgProductionDatabase,
  getMedicalPersistenceMode,
} from "@/lib/medical/persistence";

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("NODE_ENV", "development");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("medical persistence mode", () => {
  it("defaults to demo_memory", () => {
    vi.stubEnv("MEDICAL_PERSISTENCE", "");
    vi.stubEnv("MEDICAL_DEMO_MODE", "1");
    expect(getMedicalPersistenceMode()).toBe("demo_memory");
  });

  it("refuses database writes while demo mode is on without MEDICAL_ALLOW_DB_IN_DEMO", () => {
    vi.stubEnv("MEDICAL_PERSISTENCE", "database");
    vi.stubEnv("MEDICAL_DEMO_MODE", "1");
    vi.stubEnv("MEDICAL_ALLOW_DB_IN_DEMO", "");
    expect(getMedicalPersistenceMode()).toBe("demo_memory");
  });

  it("allows database persistence for isolated demo when MEDICAL_ALLOW_DB_IN_DEMO=1", () => {
    vi.stubEnv("MEDICAL_PERSISTENCE", "database");
    vi.stubEnv("MEDICAL_DEMO_MODE", "1");
    vi.stubEnv("MEDICAL_ALLOW_DB_IN_DEMO", "1");
    expect(getMedicalPersistenceMode()).toBe("database");
  });

  it("allows database persistence when demo mode is off", () => {
    vi.stubEnv("MEDICAL_PERSISTENCE", "database");
    vi.stubEnv("MEDICAL_DEMO_MODE", "");
    expect(getMedicalPersistenceMode()).toBe("database");
  });
});

describe("assertNotOrgProductionDatabase", () => {
  it("blocks the known organization project ref", () => {
    const result = assertNotOrgProductionDatabase(
      "https://ehndiifaaobawrnlcqld.supabase.co",
    );
    expect(result.ok).toBe(false);
  });

  it("accepts a different project URL", () => {
    const result = assertNotOrgProductionDatabase("https://abcd1234xyz.supabase.co");
    expect(result.ok).toBe(true);
  });
});
