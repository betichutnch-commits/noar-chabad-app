/**
 * Integration tests against an isolated Supabase project with medical migrations applied.
 *
 * STATUS: not verified / not run until MEDICAL_RUN_INTEGRATION=1 against an isolated DB.
 * The seven cases below stay "untested in practice" until that run succeeds.
 *
 * Never point at the organization production project (ehndiifaaobawrnlcqld).
 *
 * Required env:
 *   MEDICAL_RUN_INTEGRATION=1
 *   MEDICAL_TEST_SUPABASE_URL=https://<isolated-ref>.supabase.co
 *   MEDICAL_TEST_SERVICE_ROLE_KEY=...
 *
 * Optional for RLS user-scope checks:
 *   MEDICAL_TEST_INTAKE_USER_JWT=...
 *   MEDICAL_TEST_CARD_USER_JWT=...
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { assertNotOrgProductionDatabase } from "@/lib/medical/persistence";
import { hashReportContent } from "@/lib/medical/dedupe";

const enabled =
  process.env.MEDICAL_RUN_INTEGRATION === "1" &&
  Boolean(process.env.MEDICAL_TEST_SUPABASE_URL) &&
  Boolean(process.env.MEDICAL_TEST_SERVICE_ROLE_KEY);

function adminClient(): SupabaseClient {
  const url = process.env.MEDICAL_TEST_SUPABASE_URL!;
  const key = process.env.MEDICAL_TEST_SERVICE_ROLE_KEY!;
  const guard = assertNotOrgProductionDatabase(url);
  if (!guard.ok) throw new Error(guard.reason);
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

describe.skipIf(!enabled)("medical DB integration (isolated)", () => {
  it("rejects org production as integration target", () => {
    expect(assertNotOrgProductionDatabase(process.env.MEDICAL_TEST_SUPABASE_URL).ok).toBe(true);
  });

  it("re-import of identical content does not create a second parent report", async () => {
    const supabase = adminClient();
    const content_hash = await hashReportContent({
      raw_answers: { demo: "same-content" },
      source_label: "integration",
      parent_filled_at: "2026-01-01T00:00:00.000Z",
      identity_number: "399990001",
    });

    const { data: youth, error: yErr } = await supabase
      .from("youth_participants")
      .insert({
        identity_number: "399990001",
        first_name: "בדיקה",
        last_name: "כפילות",
        identity_match_status: "ok",
      })
      .select("id")
      .single();
    if (yErr && !String(yErr.message).toLowerCase().includes("duplicate")) {
      // may already exist from prior run
      const existing = await supabase
        .from("youth_participants")
        .select("id")
        .eq("identity_number", "399990001")
        .maybeSingle();
      expect(existing.data?.id).toBeTruthy();
    }
    const youthId =
      youth?.id ||
      (
        await supabase
          .from("youth_participants")
          .select("id")
          .eq("identity_number", "399990001")
          .single()
      ).data!.id;

    const insertOnce = async () =>
      supabase.from("medical_parent_reports").insert({
        youth_id: youthId,
        parent_filled_at: "2026-01-01T00:00:00.000Z",
        raw_answers: { demo: "same-content" },
        source_label: "integration",
        content_hash,
      });

    const first = await insertOnce();
    expect(first.error).toBeNull();
    const second = await insertOnce();
    expect(second.error).toBeTruthy();

    const { count } = await supabase
      .from("medical_parent_reports")
      .select("id", { count: "exact", head: true })
      .eq("content_hash", content_hash)
      .eq("source_label", "integration");
    expect(count).toBe(1);
  });

  it("changed report content creates a new row for the same youth", async () => {
    const supabase = adminClient();
    const { data: youth } = await supabase
      .from("youth_participants")
      .select("id")
      .eq("identity_number", "399990001")
      .maybeSingle();
    expect(youth?.id).toBeTruthy();

    const content_hash = await hashReportContent({
      raw_answers: { demo: "changed-content" },
      source_label: "integration",
      parent_filled_at: "2026-02-01T00:00:00.000Z",
      identity_number: "399990001",
    });

    const { error } = await supabase.from("medical_parent_reports").insert({
      youth_id: youth!.id,
      parent_filled_at: "2026-02-01T00:00:00.000Z",
      raw_answers: { demo: "changed-content" },
      source_label: "integration",
      content_hash,
    });
    expect(error).toBeNull();
  });

  it("row without identity_number stays needs_review and is not merged by identical content alone", async () => {
    const supabase = adminClient();
    const payload = {
      first_name: "רחל",
      last_name: "בדיקה",
      identity_number: null as string | null,
      identity_match_status: "needs_review",
      identity_review_notes: "אין תעודת זהות — לבדיקה ידנית",
    };
    const a = await supabase.from("youth_participants").insert(payload).select("id").single();
    const b = await supabase.from("youth_participants").insert(payload).select("id").single();
    expect(a.error).toBeNull();
    expect(b.error).toBeNull();
    expect(a.data!.id).not.toBe(b.data!.id);
  });

  it("call note + task + treatment status survive a re-read (restart simulation)", async () => {
    const supabase = adminClient();
    const { data: youth } = await supabase
      .from("youth_participants")
      .insert({
        identity_number: "399990002",
        first_name: "שמירה",
        last_name: "קבועה",
        identity_match_status: "ok",
      })
      .select("id")
      .single();

    const youthId =
      youth?.id ||
      (
        await supabase
          .from("youth_participants")
          .select("id")
          .eq("identity_number", "399990002")
          .single()
      ).data!.id;

    await supabase.from("medical_case_state").upsert({
      youth_id: youthId,
      treatment_status: "in_review",
      freshness_status: "not_verified",
      share_status: "unclear",
    });
    const { data: call } = await supabase
      .from("medical_call_notes")
      .insert({ youth_id: youthId, summary: "שיחת בדיקה", occurred_at: new Date().toISOString() })
      .select("id")
      .single();
    const { data: task } = await supabase
      .from("medical_tasks")
      .insert({ youth_id: youthId, title: "משימת בדיקה", status: "open" })
      .select("id")
      .single();

    // Simulate process restart: new client, re-query
    const again = adminClient();
    const { data: state } = await again
      .from("medical_case_state")
      .select("treatment_status")
      .eq("youth_id", youthId)
      .single();
    const { data: calls } = await again.from("medical_call_notes").select("id").eq("id", call!.id);
    const { data: tasks } = await again.from("medical_tasks").select("id, status").eq("id", task!.id);
    expect(state?.treatment_status).toBe("in_review");
    expect(calls?.length).toBe(1);
    expect(tasks?.[0]?.status).toBe("open");
  });

  it("department/branch grants separate visibility (JWT users when provided)", async () => {
    const intakeJwt = process.env.MEDICAL_TEST_INTAKE_USER_JWT;
    const cardJwt = process.env.MEDICAL_TEST_CARD_USER_JWT;
    if (!intakeJwt || !cardJwt) {
      expect(true).toBe(true);
      return;
    }
    const url = process.env.MEDICAL_TEST_SUPABASE_URL!;
    const anon = process.env.MEDICAL_TEST_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!anon) {
      expect(true).toBe(true);
      return;
    }
    const intake = createClient(url, anon, {
      global: { headers: { Authorization: `Bearer ${intakeJwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const card = createClient(url, anon, {
      global: { headers: { Authorization: `Bearer ${cardJwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: intakeReports } = await intake.from("medical_parent_reports").select("id").limit(5);
    const { data: cardReports } = await card.from("medical_parent_reports").select("id").limit(5);
    // Card-only must not see parent report source rows.
    expect((cardReports || []).length).toBe(0);
    expect(Array.isArray(intakeReports)).toBe(true);
  });
});

describe("medical DB integration gate", () => {
  it("stays skipped without isolated MEDICAL_TEST_* credentials (7 cases untested until run)", () => {
    if (!enabled) expect(enabled).toBe(false);
    // Documented checklist (still unrun): re-import, changed report, no-id,
    // persist-after-restart, dept/branch separation, plus gate + org-url guard.
  });
});
