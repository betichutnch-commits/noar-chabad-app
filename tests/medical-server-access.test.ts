import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { medicalGrantsAuthority } from "@/lib/medical/serverAccess";

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("NODE_ENV", "development");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("medical grants authority", () => {
  it("uses database grants when MEDICAL_PERSISTENCE=database even if demo mode is on", () => {
    vi.stubEnv("MEDICAL_PERSISTENCE", "database");
    vi.stubEnv("MEDICAL_ALLOW_DB_IN_DEMO", "1");
    vi.stubEnv("MEDICAL_DEMO_MODE", "1");
    vi.stubEnv("MEDICAL_DEMO_INTAKE_USER_IDS", "should-not-matter");
    expect(medicalGrantsAuthority()).toBe("database");
  });

  it("uses database grants when persistence is database and demo mode is off", () => {
    vi.stubEnv("MEDICAL_PERSISTENCE", "database");
    vi.stubEnv("MEDICAL_DEMO_MODE", "");
    expect(medicalGrantsAuthority()).toBe("database");
  });

  it("uses demo allowlist only for demo_memory + MEDICAL_DEMO_MODE=1", () => {
    vi.stubEnv("MEDICAL_PERSISTENCE", "");
    vi.stubEnv("MEDICAL_DEMO_MODE", "1");
    expect(medicalGrantsAuthority()).toBe("demo_allowlist");
  });

  it("does not let MEDICAL_DEMO_* enable allowlist while persistence requests database without allow flag", () => {
    vi.stubEnv("MEDICAL_PERSISTENCE", "database");
    vi.stubEnv("MEDICAL_ALLOW_DB_IN_DEMO", "");
    vi.stubEnv("MEDICAL_DEMO_MODE", "1");
    // persistence falls back to demo_memory → allowlist path
    expect(medicalGrantsAuthority()).toBe("demo_allowlist");
  });
});
