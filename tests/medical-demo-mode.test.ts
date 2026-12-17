import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isMedicalDemoMode, resolveDemoGrantsForUser } from "@/lib/medical/access";

beforeEach(() => {
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("medical demo mode authority", () => {
  it("ignores NEXT_PUBLIC_* for enabling demo mode", () => {
    vi.stubEnv("MEDICAL_DEMO_MODE", "");
    vi.stubEnv("NEXT_PUBLIC_MEDICAL_DEMO_MODE", "1");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL_ENV", "");
    expect(isMedicalDemoMode()).toBe(false);
  });

  it("never enables demo mode on Vercel production", () => {
    vi.stubEnv("MEDICAL_DEMO_MODE", "1");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(isMedicalDemoMode()).toBe(false);
    expect(resolveDemoGrantsForUser("any-user")).toEqual([]);
  });

  it("never enables demo mode on local next start (production NODE_ENV without VERCEL)", () => {
    vi.stubEnv("MEDICAL_DEMO_MODE", "1");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "");
    expect(isMedicalDemoMode()).toBe(false);
  });

  it("allows demo on development when MEDICAL_DEMO_MODE=1", () => {
    vi.stubEnv("MEDICAL_DEMO_MODE", "1");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("MEDICAL_DEMO_INTAKE_USER_IDS", "user-a");
    vi.stubEnv("NEXT_PUBLIC_MEDICAL_DEMO_INTAKE_USER_IDS", "user-b");
    expect(isMedicalDemoMode()).toBe(true);
    expect(resolveDemoGrantsForUser("user-a").length).toBeGreaterThan(0);
    expect(resolveDemoGrantsForUser("user-b")).toEqual([]);
  });

  it("allows demo on Vercel preview (staging) when MEDICAL_DEMO_MODE=1", () => {
    vi.stubEnv("MEDICAL_DEMO_MODE", "1");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("MEDICAL_DEMO_INTAKE_USER_IDS", "preview-user");
    expect(isMedicalDemoMode()).toBe(true);
    expect(resolveDemoGrantsForUser("preview-user").some((g) => g.capability === "intake")).toBe(true);
  });
});
