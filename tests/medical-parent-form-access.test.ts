import { describe, expect, it } from "vitest";
import {
  generateParentInviteToken,
  hashParentInviteToken,
} from "@/lib/medical/parentForm/token";
import {
  generateSessionSecret,
  hashSessionSecret,
  sessionSecretsMatch,
} from "@/lib/medical/parentForm/session";
import { CONTINUATION_LIMIT_HE } from "@/lib/medical/parentForm/messages";
import { newConditionBlock } from "@/lib/medical/parentForm/conditionBlock";
import { emptyEquipmentDetail } from "@/lib/medical/parentForm/equipment";
import { emptyParentFormAnswers, UNKNOWN_ANSWER } from "@/lib/medical/parentForm/types";
import { validateParentFormAnswers } from "@/lib/medical/parentForm/validate";
import { hashReportContent } from "@/lib/medical/dedupe";
import { isInviteUsable } from "@/lib/medical/parentForm/inviteServer";

describe("parent form access hardening", () => {
  it("uses strong opaque tokens and stores only hashes", () => {
    const a = generateParentInviteToken();
    const b = generateParentInviteToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(hashParentInviteToken(a)).toHaveLength(64);
    expect(hashParentInviteToken(a)).not.toBe(a);
  });

  it("binds sessions with timing-safe hash compare", () => {
    const secret = generateSessionSecret();
    const hash = hashSessionSecret(secret);
    expect(sessionSecretsMatch(hash, hashSessionSecret(secret))).toBe(true);
    expect(sessionSecretsMatch(hash, hashSessionSecret("other"))).toBe(false);
  });

  it("marks cancelled/expired/submitted invites unusable", () => {
    expect(isInviteUsable({ status: "cancelled", expires_at: "2099-01-01" }).ok).toBe(false);
    expect(isInviteUsable({ status: "submitted", expires_at: "2099-01-01" }).ok).toBe(false);
    expect(isInviteUsable({ status: "needs_completion", expires_at: "2099-01-01" }).ok).toBe(false);
    expect(isInviteUsable({ status: "draft", expires_at: "2000-01-01" }).expired).toBe(true);
    expect(isInviteUsable({ status: "draft", expires_at: "2099-01-01" }).ok).toBe(true);
  });

  it("explains continuation limits without promising phone digits as OTP", () => {
    expect(CONTINUATION_LIMIT_HE).toMatch(/OTP/);
    expect(CONTINUATION_LIMIT_HE).not.toMatch(/4 ספרות/);
    expect(CONTINUATION_LIMIT_HE).toMatch(/תשובות/);
  });

  it("keeps submit content hash stable without wall-clock for idempotency", async () => {
    const answers = emptyParentFormAnswers({
      filler_name: "אמא",
      filler_phone: "0501234567",
      first_name: "נועה",
      last_name: "כהן",
      consent_raw: "מאשרת",
      has_allergy_yes_no: "לא",
      other_sensitivity_prompt: "לא",
      emergency_phones_raw: "0509998877",
    });
    answers.freshness_declaration = "כן";
    expect(validateParentFormAnswers(answers).ok).toBe(true);
    const inviteId = "11111111-2222-3333-4444-555555555555";
    const raw = Object.fromEntries(
      Object.entries(answers.fields).filter(([, v]) => String(v || "").trim()),
    );
    const h1 = await hashReportContent({
      raw_answers: raw,
      source_label: `parent_form:${inviteId}`,
      parent_filled_at: null,
      identity_number: null,
    });
    const h2 = await hashReportContent({
      raw_answers: raw,
      source_label: `parent_form:${inviteId}`,
      parent_filled_at: null,
      identity_number: null,
    });
    expect(h1).toBe(h2);
  });

  it("unknown clinical fields stay needs_completion without inventing certainty", () => {
    const answers = emptyParentFormAnswers({
      filler_name: "אבא",
      filler_phone: "0501112233",
      first_name: "דני",
      last_name: "לוי",
      consent_raw: "מאשר",
      has_allergy_yes_no: "כן",
      other_sensitivity_prompt: "לא",
      emergency_phones_raw: UNKNOWN_ANSWER,
    });
    answers.freshness_declaration = "כן";
    answers.unknown_fields = ["emergency_phones_raw"];
    answers.allergies = [
      newConditionBlock({
        title: UNKNOWN_ANSWER,
        life_threatening: UNKNOWN_ANSWER,
        event_recognition_signs: UNKNOWN_ANSWER,
        recognizes_symptoms: UNKNOWN_ANSWER,
        action_instructions: UNKNOWN_ANSWER,
        equipment: emptyEquipmentDetail({ needed: "לא" }),
        unknown_fields: [
          "title",
          "life_threatening",
          "event_recognition_signs",
          "recognizes_symptoms",
          "action_instructions",
        ],
      }),
    ];
    const v = validateParentFormAnswers(answers);
    expect(v.ok).toBe(true);
    expect(v.needsCompletion).toBe(true);
  });
});
