"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Edit3,
  Eye,
  FileText,
  Phone,
  Plus,
  RotateCcw,
  Save,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useMedicalAccess } from "@/hooks/useMedicalAccess";
import {
  MedicalPreparationSheet,
  staffCardSnapshotToSheetData,
} from "@/components/medical/MedicalPreparationSheet";
import { ParentReportsReview } from "@/components/medical/ParentReportsReview";
import { FieldCompletionMark } from "@/components/medical/FieldCompletionMark";
import { ParentInvitePanel } from "@/components/medical/ParentInvitePanel";
import { VerificationRecordForm } from "@/components/medical/VerificationRecordForm";
import {
  COMPLETION_FOCUS,
  buildCaseWorkStatus,
  buildCompletionQuestions,
  completionMarkFor,
  remainingRequiredLabel,
} from "@/lib/medical/completionQuestions";
import { REQUIREMENT_STATUS_LABELS } from "@/lib/medical/publishRequirements";
import {
  ANSWER_VALUE_LABELS,
  CONDITION_KIND_LABELS,
  FLAG_CODE_LABELS,
  FRESHNESS_STATUS_LABELS,
  PROVENANCE_LABELS,
  SHARE_STATUS_LABELS,
  TREATMENT_STATUS_LABELS,
  formatMedicalDate,
  labelOrFallback,
} from "@/lib/medical/labels";
import { buildConditionDisplayTitle } from "@/lib/medical/conditionDisplay";
import { shouldShowApprovedSheet } from "@/lib/medical/publishView";
import type {
  MedicalAnswerValue,
  MedicalCondition,
  MedicalContact,
  MedicalDemoCallNote,
  MedicalDemoTask,
  MedicalFlag,
  MedicalFreshnessStatus,
  MedicalShareStatus,
  MedicalTreatmentStatus,
  MedicalYouthFile,
} from "@/lib/medical/types";
import {
  buildStaffCardSnapshot,
  isContactVerifiedForPublish,
  isValidPhoneForPublish,
  type StaffCardPreviewPayload,
} from "@/lib/medical/staffCard";
import {
  emptyVerificationRecord,
  normalizeVerificationRecord,
  parseVerificationRecord,
  serializeVerificationRecord,
  validateVerificationRecordForSave,
  type VerificationRecord,
} from "@/lib/medical/verificationRecord";

type StepId = 1 | 2 | 3;

function isAuthExpiredError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err || "");
  return /unauthorized|not authenticated|jwt|session|פג תוקף ההתחברות/i.test(raw);
}

function formatWorkSaveError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || "");
  const msg = raw.trim() || fallback;
  if (isAuthExpiredError(msg)) {
    return "פג תוקף ההתחברות — התחברו מחדש בחלון נפרד בלי לרענן את העמוד, ואז לחצו «נסה שוב»";
  }
  if (/forbidden/i.test(msg)) {
    return "אין הרשאה לשמור שינוי זה";
  }
  return msg;
}

class AuthExpiredError extends Error {
  constructor(message = "Unauthorized") {
    super(message);
    this.name = "AuthExpiredError";
  }
}

const STATUS_OPTIONS: MedicalTreatmentStatus[] = [
  "new",
  "in_review",
  "waiting_completion",
  "ready_to_approve",
  "approved",
];

const ANSWER_OPTIONS: MedicalAnswerValue[] = ["yes", "no", "unclear", "not_provided", "not_applicable"];

function newLocalId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function YouthFileView({ initialFile }: { initialFile: MedicalYouthFile }) {
  const access = useMedicalAccess();
  const durable = access.persistence === "database";

  const [step, setStep] = useState<StepId>(2);
  const [treatmentStatus, setTreatmentStatus] = useState(initialFile.treatment_status);
  const [shareStatus, setShareStatus] = useState<MedicalShareStatus>(initialFile.share_status);
  const [shareVerifiedAt, setShareVerifiedAt] = useState<string | null>(
    initialFile.share_verified_at || null,
  );
  const [shareVerifiedBy, setShareVerifiedBy] = useState<string | null>(
    initialFile.share_verified_by || null,
  );
  const [shareRecord, setShareRecord] = useState<VerificationRecord>(() =>
    parseVerificationRecord(initialFile.share_verification_basis),
  );
  const [freshnessStatus, setFreshnessStatus] = useState<MedicalFreshnessStatus>(
    initialFile.freshness_status,
  );
  const [freshnessVerifiedAt, setFreshnessVerifiedAt] = useState<string | null>(
    initialFile.freshness_verified_at || null,
  );
  const [freshnessVerifiedBy, setFreshnessVerifiedBy] = useState<string | null>(
    initialFile.freshness_verified_by || null,
  );
  const [freshnessRecord, setFreshnessRecord] = useState<VerificationRecord>(() =>
    parseVerificationRecord(initialFile.freshness_verification_basis),
  );

  const [conditions, setConditions] = useState<MedicalCondition[]>(() => [
    ...initialFile.conditions,
  ]);
  const [savingCondId, setSavingCondId] = useState<string | null>(null);
  const [inactiveDraft, setInactiveDraft] = useState<
    Record<string, { reason: string; source_kind: string; source_note: string }>
  >({});
  const [activeStatusSavingId, setActiveStatusSavingId] = useState<string | null>(null);
  const [savedCondMsg, setSavedCondMsg] = useState<Record<string, string>>({});

  const [contacts, setContacts] = useState<MedicalContact[]>(() => [...initialFile.contacts]);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactEditDraft, setContactEditDraft] = useState({
    name: "",
    relation: "",
    phone: "",
    verification: emptyVerificationRecord(),
  });
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [newContactDraft, setNewContactDraft] = useState({
    name: "",
    relation: "",
    phone: "",
    verification: emptyVerificationRecord(),
  });

  const [flags, setFlags] = useState<MedicalFlag[]>(() => [...initialFile.flags]);
  const [flagResolutionDrafts, setFlagResolutionDrafts] = useState<Record<string, string>>({});

  const [tasks, setTasks] = useState<MedicalDemoTask[]>(() => [...(initialFile.tasks || [])]);
  const [callNotes, setCallNotes] = useState<MedicalDemoCallNote[]>(() => [
    ...(initialFile.call_notes || []),
  ]);
  const [callDraft, setCallDraft] = useState("");
  const [taskDraft, setTaskDraft] = useState("");
  const [statusOpen, setStatusOpen] = useState(false);
  const [focusTargetId, setFocusTargetId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [approveMsg, setApproveMsg] = useState("");
  const [workError, setWorkError] = useState("");
  const [authExpired, setAuthExpired] = useState(false);
  const [pendingRetry, setPendingRetry] = useState<(() => Promise<void>) | null>(null);
  const [freshnessFormError, setFreshnessFormError] = useState("");
  const [freshnessFormOk, setFreshnessFormOk] = useState("");
  const [freshnessSaving, setFreshnessSaving] = useState(false);
  const [shareFormError, setShareFormError] = useState("");
  const [shareFormOk, setShareFormOk] = useState("");
  const [shareSaving, setShareSaving] = useState(false);

  const [isPublished, setIsPublished] = useState(Boolean(initialFile.has_approved_summary));
  const [hasPendingUpdate, setHasPendingUpdate] = useState(Boolean(initialFile.has_pending_update));
  const [previewData, setPreviewData] = useState<StaffCardPreviewPayload | null>(null);
  const [approvedSnapshotData, setApprovedSnapshotData] = useState<{
    version_id: string;
    approved_at: string;
    snapshot: StaffCardPreviewPayload["snapshot"];
  } | null>(() => {
    const card = initialFile.approved_card;
    if (card?.published && card.snapshot) {
      return {
        version_id: card.version_id,
        approved_at: card.approved_at,
        snapshot: card.snapshot as StaffCardPreviewPayload["snapshot"],
      };
    }
    return null;
  });
  /** When published with pending draft edits, reviewer may still open the frozen approved PDF. */
  const [forceShowApproved, setForceShowApproved] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [unpublishOpen, setUnpublishOpen] = useState(false);
  const [unpublishReason, setUnpublishReason] = useState("");

  const activeAff = initialFile.affiliations.find((a) => a.is_active);
  const openTasks = tasks.filter((t) => t.status === "open");
  const openFlags = flags.filter((f) => f.status === "open");
  const openBlockingFlags = openFlags.filter((f) => f.code !== "call_requested");

  const completionQuestions = useMemo(
    () =>
      buildCompletionQuestions({
        first_name: initialFile.first_name,
        last_name: initialFile.last_name,
        identity_number: initialFile.identity_number,
        identity_match_status: initialFile.identity_match_status,
        affiliations: initialFile.affiliations,
        share_status: shareStatus,
        share_verified_at: shareVerifiedAt,
        share_verified_by: shareVerifiedBy,
        share_verification_basis: serializeVerificationRecord(shareRecord),
        freshness_status: freshnessStatus,
        freshness_verified_at: freshnessVerifiedAt,
        freshness_verified_by: freshnessVerifiedBy,
        freshness_verification_basis: serializeVerificationRecord(freshnessRecord),
        contacts,
        flags,
        conditions,
      }),
    [
      initialFile,
      shareStatus,
      shareVerifiedAt,
      shareVerifiedBy,
      shareRecord,
      freshnessStatus,
      freshnessVerifiedAt,
      freshnessVerifiedBy,
      freshnessRecord,
      contacts,
      flags,
      conditions,
    ],
  );

  const workStatus = useMemo(
    () =>
      buildCaseWorkStatus({
        isPublished,
        hasPendingUpdate,
        questions: completionQuestions,
      }),
    [isPublished, hasPendingUpdate, completionQuestions],
  );

  const nextActionText = workStatus.nextAction;
  const requiredCount = workStatus.blockingCount;
  const hasCompletion = (code: string, targetId?: string) =>
    completionQuestions.some((q) => q.code === code && (!targetId || q.targetId === targetId));
  const markFor = (codes: string[], targetId?: string) =>
    completionMarkFor(completionQuestions, codes, targetId);
  const contactGapTone = contacts.some(isContactVerifiedForPublish) ? "advisory" : "blocking";

  const persistWork = async (payload: Record<string, unknown>) => {
    const res = await fetch(`/api/medical/youth/${initialFile.youth_id}/work`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) {
      throw new AuthExpiredError(String(json?.error || "Unauthorized"));
    }
    if (!res.ok) {
      throw new Error(String(json?.error || "שמירה נכשלה"));
    }
    return json;
  };

  const handleAuthAwareError = (err: unknown, fallback: string, retry?: () => Promise<void>) => {
    const msg = formatWorkSaveError(err, fallback);
    setWorkError(msg);
    if (isAuthExpiredError(err) || err instanceof AuthExpiredError) {
      setAuthExpired(true);
      if (retry) setPendingRetry(() => retry);
    }
  };

  const resetDemo = () => {
    if (durable) return;
    setTreatmentStatus(initialFile.treatment_status);
    setShareStatus(initialFile.share_status);
    setShareVerifiedAt(initialFile.share_verified_at || null);
    setShareRecord(parseVerificationRecord(initialFile.share_verification_basis));
    setFreshnessStatus(initialFile.freshness_status);
    setFreshnessVerifiedAt(initialFile.freshness_verified_at || null);
    setFreshnessRecord(parseVerificationRecord(initialFile.freshness_verification_basis));
    setConditions([...initialFile.conditions]);
    setContacts([...initialFile.contacts]);
    setFlags([...initialFile.flags]);
    setTasks([...(initialFile.tasks || [])]);
    setCallNotes([...(initialFile.call_notes || [])]);
    setWorkError("");
    setApproveMsg("");
    setDirty(false);
  };

  const updateConditionLocal = (id: string, patch: Partial<MedicalCondition>) => {
    setConditions((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    setPreviewData(null);
    setDirty(!durable);
  };

  const setConditionActiveStatus = async (cond: MedicalCondition, nextActive: boolean) => {
    const draft = inactiveDraft[cond.id] || {
      reason: "",
      source_kind: "staff_documented",
      source_note: "",
    };
    if (!String(draft.reason || "").trim() || !String(draft.source_note || "").trim()) {
      setSavedCondMsg((p) => ({
        ...p,
        [cond.id]: "שמירה נכשלה: נדרשים סיבה ומקור מתועדים לשינוי פעילות המצב",
      }));
      return;
    }
    if (!durable) {
      updateConditionLocal(cond.id, {
        is_active: nextActive,
        inactive_reason: nextActive ? cond.inactive_reason : draft.reason,
        inactive_source_kind: nextActive
          ? cond.inactive_source_kind
          : (draft.source_kind as MedicalCondition["inactive_source_kind"]),
        inactive_source_note: nextActive ? cond.inactive_source_note : draft.source_note,
        inactive_at: nextActive ? cond.inactive_at : new Date().toISOString(),
      });
      setSavedCondMsg((p) => ({
        ...p,
        [cond.id]: nextActive ? "הוחזר לפעיל מקומית (דמה)" : "סומן כלא פעיל מקומית (דמה)",
      }));
      return;
    }
    setActiveStatusSavingId(cond.id);
    setWorkError("");
    try {
      const json = await persistWork({
        action: "set_condition_active_status",
        condition_id: cond.id,
        is_active: nextActive,
        reason: draft.reason,
        source_kind: draft.source_kind,
        source_note: draft.source_note,
      });
      if (!json?.ok || !json.condition) {
        throw new Error("עדכון סטטוס הפעילות לא החזיר מצב מעודכן");
      }
      setConditions((prev) =>
        prev.map((c) => (c.id === cond.id ? ({ ...c, ...(json.condition as MedicalCondition) }) : c)),
      );
      setPreviewData(null);
      setHasPendingUpdate(true);
      const rev = json.draft_revision != null ? ` · טיוטה ${json.draft_revision}` : "";
      setSavedCondMsg((p) => ({
        ...p,
        [cond.id]: `${nextActive ? "הוחזר לפעיל" : "סומן כלא פעיל"} במסד${rev}`,
      }));
    } catch (err) {
      const msg = formatWorkSaveError(err, "עדכון סטטוס פעילות המצב נכשל");
      setSavedCondMsg((p) => ({ ...p, [cond.id]: `שמירה נכשלה: ${msg}` }));
      handleAuthAwareError(err, "עדכון סטטוס פעילות המצב נכשל", () =>
        setConditionActiveStatus(cond, nextActive),
      );
    } finally {
      setActiveStatusSavingId(null);
    }
  };

  const saveConditionSections = async (cond: MedicalCondition) => {
    if (!durable) {
      setSavedCondMsg((p) => ({ ...p, [cond.id]: "נשמר מקומית (מצב דמה)" }));
      return;
    }
    setSavingCondId(cond.id);
    setWorkError("");
    setSavedCondMsg((p) => ({ ...p, [cond.id]: "" }));
    try {
      const json = await persistWork({
        action: "update_condition_sections",
        condition_id: cond.id,
        life_threatening: cond.life_threatening,
        risk_determination_source: cond.risk_determination_source || "",
        risk_source_kind: cond.risk_source_kind || "",
        risk_source_at: cond.risk_source_at || "",
        triggers_raw: cond.triggers_raw || "",
        exposure_modes: cond.exposure_modes || "",
        past_events_background: cond.past_events_background || "",
        prevention_and_equipment: cond.prevention_and_equipment || "",
        equipment_needed: cond.equipment_needed,
        brings_own_equipment: cond.brings_own_equipment,
        school_aide: cond.school_aide || "not_provided",
        recognizes_symptoms: cond.recognizes_symptoms || "not_provided",
        notes_raw: cond.notes_raw || "",
        symptom_instructions: cond.symptom_instructions || "",
        symptom_instructions_origin: cond.symptom_instructions_origin || "",
        action_instructions_source_kind: cond.action_instructions_source_kind || "",
        action_instructions_source_at: cond.action_instructions_source_at || "",
        action_instructions_status: cond.action_instructions_status || "",
        prevention_status: cond.prevention_status || "",
        event_recognition_signs: cond.event_recognition_signs || "",
        event_recognition_status: cond.event_recognition_status || "",
        equipment_description: cond.equipment_description || "",
        equipment_location: cond.equipment_location || "",
        equipment_availability_checker: cond.equipment_availability_checker || "",
        equipment_training_required: cond.equipment_training_required || "not_provided",
        equipment_training_plan: cond.equipment_training_plan || "",
        activity_support_needed: cond.activity_support_needed || "not_provided",
        activity_support_notes: cond.activity_support_notes || "",
        na_reasons: cond.na_reasons || {},
        completion_basis: cond.completion_basis || "",
      });
      if (!json?.ok || !json.condition) {
        throw new Error("השמירה לא החזירה מצב מעודכן מהמסד");
      }
      setConditions((prev) =>
        prev.map((c) => (c.id === cond.id ? (json.condition as MedicalCondition) : c)),
      );
      // Invalidate any cached step-3 preview so the next visit reloads from RPC.
      setPreviewData(null);
      if (isPublished) setHasPendingUpdate(true);
      const rev = json.draft_revision != null ? ` · טיוטה ${json.draft_revision}` : "";
      setSavedCondMsg((p) => ({ ...p, [cond.id]: `נשמר במסד בהצלחה${rev}` }));
    } catch (err) {
      const msg = formatWorkSaveError(err, "שמירת סעיפי המצב הרפואי נכשלה");
      setSavedCondMsg((p) => ({ ...p, [cond.id]: `שמירה נכשלה: ${msg}` }));
      handleAuthAwareError(err, "שמירת סעיפי המצב הרפואי נכשלה", () => saveConditionSections(cond));
    } finally {
      setSavingCondId(null);
    }
  };

  const saveShareStatus = async (next: MedicalShareStatus) => {
    setShareFormOk("");
    const normalized =
      next === "granted" ? normalizeVerificationRecord(shareRecord) : shareRecord;
    if (next === "granted") {
      const invalid = validateVerificationRecordForSave(
        normalized,
        "share",
        initialFile.reports,
      );
      if (invalid) {
        setShareRecord(normalized);
        setShareFormError(invalid);
        setWorkError(invalid);
        return;
      }
    }
    if (access.loading) {
      const msg = "טוען הרשאות שמירה… נסו שוב בעוד רגע";
      setShareFormError(msg);
      setWorkError(msg);
      return;
    }
    if (!durable) {
      setShareStatus(next);
      setShareVerifiedAt(next === "granted" ? new Date().toISOString() : null);
      setShareVerifiedBy(next === "granted" ? access.userId || "demo-verifier" : null);
      if (next === "granted") setShareRecord(normalized);
      setShareFormError("");
      setShareFormOk(next === "granted" ? "אישור השיתוף תועד במסך (מצב דמה — לא נשמר לשרת)" : "");
      setDirty(true);
      return;
    }
    setShareSaving(true);
    try {
      setShareFormError("");
      setWorkError("");
      const json = await persistWork({
        action: "set_share_status",
        share_status: next,
        verification: next === "granted" ? normalized : undefined,
      });
      setShareStatus(next);
      setShareVerifiedAt(json.share_verified_at ?? (next === "granted" ? new Date().toISOString() : null));
      setShareVerifiedBy(
        json.share_verified_by != null
          ? String(json.share_verified_by)
          : next === "granted"
            ? access.userId || shareVerifiedBy
            : null,
      );
      if (json.share_verification_basis) {
        setShareRecord(parseVerificationRecord(String(json.share_verification_basis)));
      } else if (next === "granted") {
        setShareRecord(normalized);
      }
      if (json.call) {
        setCallNotes((prev) => [
          {
            id: String(json.call.id),
            summary: String(json.call.summary),
            created_at: String(json.call.created_at || json.call.occurred_at || new Date().toISOString()),
          },
          ...prev,
        ]);
      }
      setPreviewData(null);
      if (isPublished) setHasPendingUpdate(true);
      setShareFormOk(next === "granted" ? "אישור השיתוף נשמר בהצלחה" : "סטטוס השיתוף עודכן");
    } catch (err) {
      const msg = formatWorkSaveError(err, "שמירת סטטוס שיתוף נכשלה");
      setShareFormError(msg);
      handleAuthAwareError(err, "שמירת סטטוס שיתוף נכשלה", () => saveShareStatus(next));
    } finally {
      setShareSaving(false);
    }
  };

  const saveFreshness = async (next: MedicalFreshnessStatus) => {
    setFreshnessFormOk("");
    const normalized =
      next === "verified_with_parent"
        ? normalizeVerificationRecord(freshnessRecord)
        : freshnessRecord;
    if (next === "verified_with_parent") {
      const invalid = validateVerificationRecordForSave(
        normalized,
        "freshness",
        initialFile.reports,
      );
      if (invalid) {
        setFreshnessRecord(normalized);
        setFreshnessFormError(invalid);
        setWorkError(invalid);
        return;
      }
    }
    if (access.loading) {
      const msg = "טוען הרשאות שמירה… נסו שוב בעוד רגע";
      setFreshnessFormError(msg);
      setWorkError(msg);
      return;
    }
    const documentedAt = next === "verified_with_parent" ? new Date().toISOString().slice(0, 10) : null;
    if (!durable) {
      setFreshnessStatus(next);
      setFreshnessVerifiedAt(documentedAt);
      setFreshnessVerifiedBy(
        next === "verified_with_parent" ? access.userId || "demo-verifier" : null,
      );
      if (next === "verified_with_parent") setFreshnessRecord(normalized);
      setFreshnessFormError("");
      setFreshnessFormOk(
        next === "verified_with_parent"
          ? "אימות העדכניות תועד במסך (מצב דמה — לא נשמר לשרת)"
          : "סומן כדורש עדכון",
      );
      setDirty(true);
      return;
    }
    setFreshnessSaving(true);
    try {
      setFreshnessFormError("");
      setWorkError("");
      const json = await persistWork({
        action: "set_freshness",
        freshness_status: next,
        verification: next === "verified_with_parent" ? normalized : undefined,
      });
      setFreshnessStatus(next);
      setFreshnessVerifiedAt(json.freshness_verified_at ?? documentedAt);
      setFreshnessVerifiedBy(
        json.freshness_verified_by != null
          ? String(json.freshness_verified_by)
          : next === "verified_with_parent"
            ? access.userId || freshnessVerifiedBy
            : null,
      );
      if (json.freshness_verification_basis) {
        setFreshnessRecord(parseVerificationRecord(String(json.freshness_verification_basis)));
      } else if (next === "verified_with_parent") {
        setFreshnessRecord(normalized);
      }
      if (json.call) {
        setCallNotes((prev) => [
          {
            id: String(json.call.id),
            summary: String(json.call.summary),
            created_at: String(json.call.created_at || json.call.occurred_at || new Date().toISOString()),
          },
          ...prev,
        ]);
      }
      setPreviewData(null);
      if (isPublished) setHasPendingUpdate(true);
      setFreshnessFormOk(
        next === "verified_with_parent" ? "אימות העדכניות נשמר בהצלחה" : "סומן כדורש עדכון",
      );
    } catch (err) {
      const msg = formatWorkSaveError(err, "שמירת עדכניות נכשלה");
      setFreshnessFormError(msg);
      handleAuthAwareError(err, "שמירת עדכניות נכשלה", () => saveFreshness(next));
    } finally {
      setFreshnessSaving(false);
    }
  };

  const submitVerifyContact = async (contactId: string) => {
    const { name, relation, phone, verification } = contactEditDraft;
    if (!name.trim() || !relation.trim() || phone.replace(/\D/g, "").length < 9) {
      setWorkError("יש להזין שם, קרבה ומספר טלפון תקין (לפחות 9 ספרות)");
      return;
    }
    const invalid = validateVerificationRecordForSave(
      verification,
      "contact",
      initialFile.reports,
    );
    if (invalid) {
      setWorkError(invalid);
      return;
    }
    if (!durable) {
      setContacts((prev) =>
        prev.map((c) =>
          c.id === contactId
            ? {
                ...c,
                name: name.trim(),
                relation: relation.trim(),
                phone: phone.trim(),
                needs_review: false,
                verified_with_parent: true,
                verified_at: new Date().toISOString(),
                verification_basis: serializeVerificationRecord(verification),
              }
            : c,
        ),
      );
      setEditingContactId(null);
      setDirty(true);
      return;
    }
    try {
      setWorkError("");
      const json = await persistWork({
        action: "verify_contact",
        contact_id: contactId,
        name: name.trim(),
        relation: relation.trim(),
        phone: phone.trim(),
        verification,
      });
      setContacts((prev) =>
        prev.map((c) => (c.id === contactId ? (json.contact as MedicalContact) : c)),
      );
      setEditingContactId(null);
      setPreviewData(null);
      if (isPublished) setHasPendingUpdate(true);
    } catch (err) {
      setWorkError(err instanceof Error ? err.message : "אימות איש קשר נכשל");
    }
  };

  const submitAddContact = async () => {
    const { name, relation, phone, verification } = newContactDraft;
    if (!name.trim() || !relation.trim() || phone.replace(/\D/g, "").length < 9) {
      setWorkError("יש להזין שם, קרבה ומספר טלפון תקין (לפחות 9 ספרות)");
      return;
    }
    const invalid = validateVerificationRecordForSave(
      verification,
      "contact",
      initialFile.reports,
    );
    if (invalid) {
      setWorkError(invalid);
      return;
    }
    if (!durable) {
      setContacts((prev) => [
        ...prev,
        {
          id: newLocalId("ct"),
          name: name.trim(),
          relation: relation.trim(),
          phone: phone.trim(),
          needs_review: false,
          verified_with_parent: true,
          verified_at: new Date().toISOString(),
          verification_basis: serializeVerificationRecord(verification),
        },
      ]);
      setNewContactDraft({
        name: "",
        relation: "",
        phone: "",
        verification: emptyVerificationRecord(),
      });
      setAddContactOpen(false);
      setDirty(true);
      return;
    }
    try {
      setWorkError("");
      const json = await persistWork({
        action: "add_contact",
        name: name.trim(),
        relation: relation.trim(),
        phone: phone.trim(),
        verified_with_parent: true,
        verification,
      });
      setContacts((prev) => [...prev, json.contact as MedicalContact]);
      setNewContactDraft({
        name: "",
        relation: "",
        phone: "",
        verification: emptyVerificationRecord(),
      });
      setAddContactOpen(false);
      setPreviewData(null);
      if (isPublished) setHasPendingUpdate(true);
    } catch (err) {
      setWorkError(err instanceof Error ? err.message : "הוספת איש קשר נכשלה");
    }
  };

  const resolveFlag = async (flagId: string) => {
    const resolutionNote = (flagResolutionDrafts[flagId] || "").trim();
    if (!resolutionNote) {
      setWorkError("נדרש תיעוד הפתרון לפני סגירת החוסר");
      return;
    }
    if (!durable) {
      setFlags((prev) =>
        prev.map((f) =>
          f.id === flagId ? { ...f, status: "resolved", resolution_note: resolutionNote } : f,
        ),
      );
      setDirty(true);
      return;
    }
    try {
      setWorkError("");
      const json = await persistWork({
        action: "resolve_flag",
        flag_id: flagId,
        resolution_note: resolutionNote,
      });
      setFlags((prev) =>
        prev.map((f) =>
          f.id === flagId ? { ...f, status: "resolved", resolution_note: resolutionNote } : f,
        ),
      );
      if (json.call) {
        setCallNotes((prev) => [
          {
            id: String(json.call.id),
            summary: String(json.call.summary),
            created_at: String(json.call.occurred_at || new Date().toISOString()),
          },
          ...prev,
        ]);
      }
      setPreviewData(null);
      if (isPublished) setHasPendingUpdate(true);
    } catch (err) {
      setWorkError(err instanceof Error ? err.message : "סגירת החוסר נכשלה");
    }
  };

  const addCallNote = async () => {
    const summary = callDraft.trim();
    if (!summary) return;
    if (!durable) {
      setCallNotes((prev) => [
        { id: newLocalId("call"), summary, created_at: new Date().toISOString() },
        ...prev,
      ]);
      setCallDraft("");
      setDirty(true);
      return;
    }
    try {
      setWorkError("");
      const json = await persistWork({ action: "add_call", summary });
      setCallNotes((prev) => [
        {
          id: String(json.call?.id || newLocalId("call")),
          summary,
          created_at: String(json.call?.occurred_at || new Date().toISOString()),
        },
        ...prev,
      ]);
      setCallDraft("");
    } catch (err) {
      setWorkError(err instanceof Error ? err.message : "שמירת שיחה נכשלה");
    }
  };

  const addTask = async () => {
    const title = taskDraft.trim();
    if (!title) return;
    if (!durable) {
      setTasks((prev) => [
        ...prev,
        { id: newLocalId("task"), title, status: "open", created_at: new Date().toISOString() },
      ]);
      setTaskDraft("");
      setDirty(true);
      return;
    }
    try {
      setWorkError("");
      const json = await persistWork({ action: "add_task", title });
      setTasks((prev) => [
        ...prev,
        {
          id: String(json.task?.id || newLocalId("task")),
          title,
          status: "open",
          created_at: String(json.task?.created_at || new Date().toISOString()),
        },
      ]);
      setTaskDraft("");
    } catch (err) {
      setWorkError(err instanceof Error ? err.message : "שמירת משימה נכשלה");
    }
  };

  const toggleTask = async (id: string) => {
    const cur = tasks.find((t) => t.id === id);
    if (!cur) return;
    const nextStatus = cur.status === "open" ? "done" : "open";
    if (!durable) {
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, status: nextStatus } : t)));
      setDirty(true);
      return;
    }
    try {
      setWorkError("");
      await persistWork({ action: "toggle_task", task_id: id, status: nextStatus });
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, status: nextStatus } : t)));
    } catch (err) {
      setWorkError(err instanceof Error ? err.message : "עדכון משימה נכשל");
    }
  };

  const setTreatmentStatusDurable = async (next: MedicalTreatmentStatus) => {
    setTreatmentStatus(next);
    setStatusOpen(false);
    if (!durable) {
      setDirty(true);
      return;
    }
    try {
      setWorkError("");
      await persistWork({ action: "set_treatment_status", treatment_status: next });
    } catch (err) {
      setWorkError(err instanceof Error ? err.message : "שמירת סטטוס נכשלה");
    }
  };

  const loadApprovePreview = async () => {
    if (!durable) return;
    setPreviewLoading(true);
    setApproveMsg("");
    setWorkError("");
    try {
      const res = await fetch(`/api/medical/youth/${initialFile.youth_id}/approve`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "טעינת תצוגה מקדימה נכשלה");
      setPreviewData(json.preview || null);
      setHasPendingUpdate(Boolean(json.has_pending_update));
      if (json.approved_card?.published && json.approved_card?.snapshot) {
        setApprovedSnapshotData({
          version_id: String(json.approved_card.version_id),
          approved_at: String(json.approved_card.approved_at),
          snapshot: json.approved_card.snapshot as StaffCardPreviewPayload["snapshot"],
        });
        setIsPublished(true);
      }
      // Viewing draft for (re)approval — not the frozen approved PDF.
      setForceShowApproved(false);
    } catch (err) {
      setWorkError(err instanceof Error ? err.message : "טעינת תצוגה מקדימה נכשלה");
    } finally {
      setPreviewLoading(false);
    }
  };

  const highlightClass = (id: string) =>
    `transition-shadow ${
      focusTargetId === id ? "ring-2 ring-brand-cyan ring-offset-2" : ""
    }`;

  const focusCompletionTarget = (targetId: string) => {
    if (targetId === COMPLETION_FOCUS.callNotes) {
      setStep(1);
    }
    if (targetId === COMPLETION_FOCUS.contacts) {
      const incomplete = contacts.find((c) => !isContactVerifiedForPublish(c));
      if (incomplete) {
        setEditingContactId(incomplete.id);
        setContactEditDraft({
          name: incomplete.name || "",
          relation: incomplete.relation || "",
          phone: incomplete.phone || "",
          verification: parseVerificationRecord(incomplete.verification_basis),
        });
      } else {
        setAddContactOpen(true);
      }
    }
    setFocusTargetId(targetId);
    window.setTimeout(() => {
      const root = document.getElementById(targetId);
      root?.scrollIntoView({ behavior: "smooth", block: "center" });
      const field = root?.querySelector<HTMLElement>("input, textarea, select");
      field?.focus();
    }, targetId === COMPLETION_FOCUS.callNotes ? 80 : 0);
    window.setTimeout(() => {
      setFocusTargetId((cur) => (cur === targetId ? null : cur));
    }, 2500);
  };

  const goToNextCompletion = () => {
    const queue = [
      ...completionQuestions.filter((q) => q.severity === "blocking"),
      ...completionQuestions.filter((q) => q.severity === "advisory"),
    ];
    if (queue.length === 0) return;
    const current = queue.findIndex((q) => q.targetId === focusTargetId);
    const next = queue[current >= 0 ? current + 1 : 0] || queue[0];
    if (next.targetId !== COMPLETION_FOCUS.callNotes && step !== 2) {
      setStep(2);
    }
    focusCompletionTarget(next.targetId);
  };

  const goToStep = (next: StepId) => {
    setStep(next);
    if (next !== 3 || !durable || !access.capabilities.approve) return;
    // Published with no pending draft → show approved PDF view (do not force draft reload).
    if (isPublished && !hasPendingUpdate && approvedSnapshotData) {
      setForceShowApproved(true);
      setPreviewData(null);
      return;
    }
    // Not published yet, or published but draft changed → load current draft for approval gates.
    void loadApprovePreview();
  };

  const confirmApproveAndPublish = async () => {
    if (!previewData) return;
    setPublishing(true);
    setWorkError("");
    setApproveMsg("");
    try {
      const res = await fetch(`/api/medical/youth/${initialFile.youth_id}/approve`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          based_on_draft_revision: previewData.draft_revision,
          based_on_draft_hash: previewData.draft_hash,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "אישור ופרסום נכשלו");
      const approvedSnapshot =
        (json.snapshot as StaffCardPreviewPayload["snapshot"] | null) || previewData.snapshot;
      setIsPublished(true);
      setHasPendingUpdate(false);
      setTreatmentStatus("approved");
      setApprovedSnapshotData({
        version_id: String(json.version_id || ""),
        approved_at: String(json.approved_at || new Date().toISOString()),
        snapshot: approvedSnapshot,
      });
      // Drop draft preview so the sheet switches to approved mode and unlocks PDF.
      setPreviewData(null);
      setForceShowApproved(true);
      setApproveMsg("הגרסה אושרה וכרטיס הצוות פורסם בהצלחה. ניתן כעת להפיק PDF.");
    } catch (err) {
      setWorkError(err instanceof Error ? err.message : "אישור ופרסום נכשלו");
    } finally {
      setPublishing(false);
    }
  };

  const confirmUnpublish = async () => {
    const reason = unpublishReason.trim();
    if (!reason) {
      setWorkError("יש להזין נימוק להסרה מפרסום");
      return;
    }
    setPublishing(true);
    setWorkError("");
    setApproveMsg("");
    try {
      const res = await fetch(`/api/medical/youth/${initialFile.youth_id}/approve`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "הסרה מפרסום נכשלה");
      setIsPublished(false);
      setHasPendingUpdate(false);
      setApprovedSnapshotData(null);
      setForceShowApproved(false);
      setUnpublishOpen(false);
      setUnpublishReason("");
      setApproveMsg("הכרטיס הוסר מפרסום והפעולה תועדה.");
      // Reload draft preview so step 3 is not stuck on a cleared approved view.
      void loadApprovePreview();
    } catch (err) {
      setWorkError(err instanceof Error ? err.message : "הסרה מפרסום נכשלה");
    } finally {
      setPublishing(false);
    }
  };

  const showApprovedSheet = shouldShowApprovedSheet({
    isPublished,
    hasPendingUpdate,
    forceShowApproved,
    hasApprovedSnapshot: Boolean(approvedSnapshotData),
    hasDraftPreview: Boolean(previewData),
  });

  const sheetDataForPreview = useMemo(() => {
    // PDF only from the immutable approved snapshot — never from draft preview.
    if (showApprovedSheet && approvedSnapshotData) {
      return staffCardSnapshotToSheetData({
        snapshot: approvedSnapshotData.snapshot,
        approvedAt: approvedSnapshotData.approved_at,
        versionId: approvedSnapshotData.version_id,
        mode: "approved",
      });
    }
    if (previewData) {
      return staffCardSnapshotToSheetData({
        snapshot: previewData.snapshot,
        approvedAt: new Date().toISOString(),
        versionId: `טיוטה-${previewData.draft_revision}`,
        mode: "draft",
      });
    }
    if (!durable) {
      return staffCardSnapshotToSheetData({
        snapshot: buildStaffCardSnapshot({ ...initialFile, conditions }),
        approvedAt: new Date().toISOString(),
        versionId: "טיוטה-דמה",
        mode: "draft",
      });
    }
    return null;
  }, [approvedSnapshotData, previewData, showApprovedSheet, durable, initialFile, conditions]);

  return (
    <div dir="rtl" className="mx-auto max-w-6xl space-y-4 p-3 pb-24 md:p-6 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/medical" className="inline-flex items-center gap-1 text-sm font-bold text-brand-cyan">
          <ArrowRight size={14} /> חזרה לתיקים
        </Link>
        {!durable && dirty && (
          <button
            type="button"
            onClick={resetDemo}
            className="inline-flex items-center gap-1 text-xs font-bold text-amber-900 underline"
          >
            <RotateCcw size={12} /> איפוס דמה
          </button>
        )}
      </div>

      {/* Header + Clear Next Action + 3-Step Stepper */}
      <header className="rounded-2xl border border-border-subtle bg-white p-4 shadow-sm print:hidden">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-gray-500">
              {initialFile.first_name} {initialFile.last_name}
              {activeAff
                ? ` · ${activeAff.department} · ${activeAff.branch_raw} · כיתה ${activeAff.grade || "לא נמסר"}`
                : ""}
              {initialFile.identity_number ? ` · ת.ז. ${initialFile.identity_number}` : ""}
            </p>
            <p
              className={`mt-1 inline-flex rounded-full px-2.5 py-1 text-xs font-black ${
                workStatus.kind === "published"
                  ? "bg-emerald-50 text-emerald-900"
                  : workStatus.kind === "ready_for_review"
                    ? "bg-sky-50 text-sky-900"
                    : "bg-amber-50 text-amber-950"
              }`}
            >
              {workStatus.label}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-black text-brand-dark md:text-xl">
                {requiredCount > 0 ? remainingRequiredLabel(requiredCount) : nextActionText}
              </h1>
              {requiredCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  className="!px-3 !py-1.5 text-xs"
                  onClick={goToNextCompletion}
                >
                  מעבר להשלמה הבאה
                </Button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setStatusOpen((v) => !v)}
              className="rounded-md bg-cyan-50 px-2.5 py-1 text-[11px] font-bold text-cyan-800 underline"
            >
              {TREATMENT_STATUS_LABELS[treatmentStatus]}
            </button>
            <span className="rounded-md bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900">
              {FRESHNESS_STATUS_LABELS[freshnessStatus]}
            </span>
            <span
              className={`rounded-md px-2.5 py-1 text-[11px] font-bold ${
                isPublished ? "bg-emerald-50 text-emerald-800" : "bg-gray-100 text-gray-600"
              }`}
            >
              {isPublished ? "מאושר ומפורסם" : "טיוטה — לא להפצה"}
            </span>
          </div>
        </div>

        {statusOpen && (
          <div className="mt-2 flex flex-wrap gap-1.5 border-t border-gray-100 pt-2">
            {STATUS_OPTIONS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => void setTreatmentStatusDurable(st)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  treatmentStatus === st
                    ? "bg-gray-900 text-white"
                    : "border border-gray-200 bg-white text-gray-600"
                }`}
              >
                {TREATMENT_STATUS_LABELS[st]}
              </button>
            ))}
          </div>
        )}

        <nav aria-label="שלבי העבודה" className="mt-4 grid gap-2 sm:grid-cols-3">
          {[
            { id: 1 as StepId, label: "1. בדיקת תשובות ההורה", icon: FileText },
            { id: 2 as StepId, label: "2. השלמות ועריכת המסמך", icon: Edit3 },
            { id: 3 as StepId, label: "3. תצוגה מקדימה ואישור", icon: Eye },
          ].map((s) => {
            const Icon = s.icon;
            const active = step === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => goToStep(s.id)}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-black transition ${
                  active
                    ? "border-brand-dark bg-brand-dark text-white"
                    : "border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100"
                }`}
              >
                <Icon size={14} />
                {s.label}
              </button>
            );
          })}
        </nav>

        {workError && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
            {workError}
          </div>
        )}
        {authExpired && (
          <div className="mt-3 space-y-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-3 text-xs text-amber-950">
            <p className="font-black">נדרשת התחברות מחדש</p>
            <p className="font-bold">
              הטקסט שהקלדתם נשמר במסך ולא נמחק. פתחו התחברות בחלון נפרד, השלימו כניסה, וחזרו לכאן בלי
              לרענן את העמוד.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className="!px-3 !py-1.5 text-xs"
                onClick={() => {
                  window.open("/", "_blank", "noopener,noreferrer");
                }}
              >
                פתיחת התחברות בחלון נפרד
              </Button>
              <Button
                type="button"
                variant="outline"
                className="!px-3 !py-1.5 text-xs"
                onClick={() => {
                  const retry = pendingRetry;
                  setAuthExpired(false);
                  setWorkError("");
                  setPendingRetry(null);
                  if (retry) void retry();
                }}
              >
                נסה שוב (אחרי התחברות)
              </Button>
            </div>
          </div>
        )}
        {approveMsg && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900">
            {approveMsg}
          </div>
        )}
        {durable && hasPendingUpdate && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950">
            קיים עדכון חדש הממתין לאישור — הגרסה המאושרת לצוות לא נדרסה. עבור לצעד 3 כדי לאשר גרסה מעודכנת.
          </div>
        )}
      </header>

      {/* STEP 1: Read-only Parent Reports + Internal Calls/Tasks */}
      {step === 1 && (
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.9fr)] lg:items-start print:hidden">
          <div className="rounded-2xl border border-border-subtle bg-white p-5">
            <ParentReportsReview
              reports={initialFile.reports}
              onContinue={() => goToStep(2)}
            />
          </div>

          <aside
            id={COMPLETION_FOCUS.callNotes}
            className={`rounded-2xl border border-border-subtle bg-white p-4 space-y-4 ${highlightClass(COMPLETION_FOCUS.callNotes)}`}
          >
            <h3 className="text-sm font-black text-brand-dark">שיחות ומשימות פנימיות</h3>
            <div className="space-y-2">
              <div className="flex gap-2">
                <div className="flex-1">
                <FieldCompletionMark
                  tone={hasCompletion("call_requested") ? "advisory" : null}
                  hint="ההורה ביקש שיחה. לא חוסם פרסום."
                >
                <Input
                  value={callDraft}
                  onChange={(e) => setCallDraft(e.target.value)}
                  placeholder="סיכום שיחה / בירור"
                />
                </FieldCompletionMark>
                </div>
                <Button
                  type="button"
                  className="!px-3 !py-2 text-xs shrink-0"
                  icon={<Phone size={13} />}
                  onClick={() => void addCallNote()}
                >
                  תעד
                </Button>
              </div>
              <div className="flex gap-2">
                <Input
                  value={taskDraft}
                  onChange={(e) => setTaskDraft(e.target.value)}
                  placeholder="משימה חדשה"
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="!px-3 !py-2 text-xs shrink-0"
                  icon={<Plus size={13} />}
                  onClick={() => void addTask()}
                >
                  הוסף
                </Button>
              </div>
            </div>

            {openTasks.length > 0 && (
              <ul className="space-y-1.5">
                {openTasks.map((t) => (
                  <li key={t.id} className="flex items-center justify-between rounded-lg bg-gray-50 px-2.5 py-2 text-xs">
                    <span className="font-bold text-gray-800">{t.title}</span>
                    <button
                      type="button"
                      className="text-[11px] font-bold text-brand-cyan underline"
                      onClick={() => void toggleTask(t.id)}
                    >
                      בוצע
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {callNotes.length > 0 && (
              <div className="border-t border-gray-100 pt-3">
                <p className="mb-1.5 text-xs font-bold text-gray-500">שיחות אחרונות</p>
                <ul className="space-y-1.5 text-xs text-gray-600">
                  {callNotes.slice(0, 5).map((n) => (
                    <li key={n.id}>
                      <span className="font-bold text-gray-400">{formatMedicalDate(n.created_at)} · </span>
                      {n.summary}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </aside>
        </section>
      )}

      {/* STEP 2: Per-condition Document Sections + Documented Publish Preconditions */}
      {step === 2 && (
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(310px,0.95fr)] lg:items-start print:hidden">
          {/* Left: Per-condition structured sections */}
          <div className="space-y-4 rounded-2xl border border-border-subtle bg-white p-5">
            {durable ? <ParentInvitePanel youthId={initialFile.youth_id} /> : null}
            <div>
              <h2 className="text-base font-black text-brand-dark">
                צעד 2: השלמות ועריכת סעיפי המסמך (לכל מצב רפואי בנפרד)
              </h2>
              <p className="text-xs text-gray-500">
                כל שמירה מעדכנת את טיוטת המסמך בלבד ואינה משנה את דיווח ההורה המקורי.
              </p>
              {completionQuestions.length > 0 && (
                <ul className="mt-3 space-y-1.5">
                  {completionQuestions.map((q) => (
                    <li key={q.id} className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`rounded px-1.5 py-0.5 font-black ${
                          q.severity === "blocking"
                            ? "bg-rose-100 text-rose-900"
                            : "bg-amber-100 text-amber-950"
                        }`}
                      >
                        {q.status
                          ? REQUIREMENT_STATUS_LABELS[q.status]
                          : q.severity === "blocking"
                            ? "חסר"
                            : "דורש בירור"}
                      </span>
                      <button
                        type="button"
                        className="font-bold text-brand-dark underline"
                        onClick={() => focusCompletionTarget(q.targetId)}
                      >
                        {q.title}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {conditions.length === 0 ? (
              <p className="text-sm text-gray-500">אין מצבים רפואיים מדווחים בתיק זה.</p>
            ) : (
              conditions.map((cond, idx) => (
                <div
                  key={cond.id}
                  className="rounded-xl border border-gray-200 bg-gray-50/40 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-2">
                    <h3 className="text-sm font-black text-brand-dark">
                      מצב #{idx + 1}:{" "}
                      {buildConditionDisplayTitle({
                        condition_kind: cond.condition_kind,
                        description_raw: cond.description_raw,
                        triggers_raw: cond.triggers_raw,
                        kindLabel: labelOrFallback(
                          CONDITION_KIND_LABELS,
                          cond.condition_kind,
                          cond.condition_kind,
                        ),
                      })}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2">
                      {cond.is_active === false ? (
                        <span className="rounded bg-stone-200 px-2 py-0.5 text-[10px] font-bold text-stone-800">
                          לא פעיל
                        </span>
                      ) : null}
                      <span className="rounded bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        מקור: {labelOrFallback(PROVENANCE_LABELS, cond.provenance, cond.provenance)}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-border-subtle bg-white p-3 space-y-2">
                    <p className="text-[11px] font-bold text-gray-700">פעילות במסמך הארגוני</p>
                    {cond.is_active === false ? (
                      <p className="text-[11px] text-stone-700">
                        סומן כלא פעיל
                        {cond.inactive_at
                          ? ` ב־${String(cond.inactive_at).slice(0, 10)}`
                          : ""}
                        {cond.inactive_reason ? ` · ${cond.inactive_reason}` : ""}
                        {cond.inactive_source_note ? ` · מקור: ${cond.inactive_source_note}` : ""}
                        . אינו נכלל בטיוטת מסמך חדשה ואינו חוסם פרסום. דיווחי המקור נשמרים.
                      </p>
                    ) : (
                      <p className="text-[11px] text-gray-600">
                        מצב פעיל בטיוטה. היעדרות מדיווח הורה חדש אינה משביתה אוטומטית.
                      </p>
                    )}
                    <div className="grid gap-2 sm:grid-cols-3">
                      <label className="text-[11px] font-bold text-gray-700 sm:col-span-1">
                        סיבה
                        <Input
                          className="mt-1"
                          value={inactiveDraft[cond.id]?.reason || ""}
                          onChange={(e) =>
                            setInactiveDraft((prev) => ({
                              ...prev,
                              [cond.id]: {
                                reason: e.target.value,
                                source_kind: prev[cond.id]?.source_kind || "staff_documented",
                                source_note: prev[cond.id]?.source_note || "",
                              },
                            }))
                          }
                          placeholder="למשל: ההורה אישר שהמצב אינו רלוונטי יותר"
                        />
                      </label>
                      <label className="text-[11px] font-bold text-gray-700">
                        סוג מקור
                        <select
                          className="mt-1 w-full rounded-md border border-border-subtle bg-white px-2 py-2 text-sm"
                          value={inactiveDraft[cond.id]?.source_kind || "staff_documented"}
                          onChange={(e) =>
                            setInactiveDraft((prev) => ({
                              ...prev,
                              [cond.id]: {
                                reason: prev[cond.id]?.reason || "",
                                source_kind: e.target.value,
                                source_note: prev[cond.id]?.source_note || "",
                              },
                            }))
                          }
                        >
                          <option value="staff_documented">תיעוד צוות</option>
                          <option value="parent_clarification">הבהרת הורה</option>
                          <option value="medical_document">מסמך רפואי</option>
                          <option value="other">אחר</option>
                        </select>
                      </label>
                      <label className="text-[11px] font-bold text-gray-700">
                        מקור מזהה
                        <Input
                          className="mt-1"
                          value={inactiveDraft[cond.id]?.source_note || ""}
                          onChange={(e) =>
                            setInactiveDraft((prev) => ({
                              ...prev,
                              [cond.id]: {
                                reason: prev[cond.id]?.reason || "",
                                source_kind: prev[cond.id]?.source_kind || "staff_documented",
                                source_note: e.target.value,
                              },
                            }))
                          }
                          placeholder="למשל: שיחה עם האם 17/12/2026"
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {cond.is_active === false ? (
                        <Button
                          type="button"
                          variant="secondary"
                          className="px-3 py-2 text-sm"
                          disabled={activeStatusSavingId === cond.id}
                          onClick={() => void setConditionActiveStatus(cond, true)}
                        >
                          {activeStatusSavingId === cond.id ? "מעדכן..." : "החזרה לפעיל"}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="secondary"
                          className="px-3 py-2 text-sm"
                          disabled={activeStatusSavingId === cond.id}
                          onClick={() => void setConditionActiveStatus(cond, false)}
                        >
                          {activeStatusSavingId === cond.id ? "מעדכן..." : "סימון כלא פעיל"}
                        </Button>
                      )}
                    </div>
                  </div>
                  <div
                    id={COMPLETION_FOCUS.description(cond.id)}
                    className={highlightClass(COMPLETION_FOCUS.description(cond.id))}
                  >
                    {(() => {
                      const m = markFor(
                        ["condition_description_missing", "allergy_triggers_missing"],
                        COMPLETION_FOCUS.description(cond.id),
                      );
                      return (
                        <FieldCompletionMark
                          tone={m.tone}
                          status={m.status}
                          hint={m.hint || "נדרש תיאור ברור; באלרגיה גם רשימת חומרים כפי שנמסרו."}
                        >
                          <div className="space-y-2">
                            <p className="text-[11px] font-bold text-gray-500">תיאור וחומרים</p>
                            <label className="mb-1 block text-xs font-bold text-gray-700">
                              {cond.condition_kind === "allergy"
                                ? "חומר / מוצר אלרגני (מהמקור)"
                                : "ממה להיזהר / גורם (מהמקור)"}
                            </label>
                            <Input
                              value={cond.triggers_raw || ""}
                              onChange={(e) =>
                                updateConditionLocal(cond.id, { triggers_raw: e.target.value })
                              }
                              placeholder={
                                cond.condition_kind === "allergy"
                                  ? "למשל: בוטנים / שומשום"
                                  : "למשל: מוצרי חלב / מאמץ"
                              }
                            />
                          </div>
                        </FieldCompletionMark>
                      );
                    })()}
                  </div>

                  <div
                    id={COMPLETION_FOCUS.risk(cond.id)}
                    className={`grid gap-3 sm:grid-cols-2 ${highlightClass(COMPLETION_FOCUS.risk(cond.id))}`}
                  >
                    {(() => {
                      const m = markFor(
                        [
                          "risk_severity_unclear",
                          "risk_source_missing",
                          "risk_severity_na_without_reason",
                          "risk_severity_na_not_allowed",
                        ],
                        COMPLETION_FOCUS.risk(cond.id),
                      );
                      return (
                    <FieldCompletionMark
                      tone={m.tone}
                      status={m.status}
                      hint={
                        m.hint ||
                        "בחרו חומרה מפורשת עם מקור, או לא רלוונטי עם נימוק. אין להסיק מתסמינים או מציוד."
                      }
                    >
                      <div>
                      <label className="mb-1 block text-xs font-bold text-gray-700">
                        חומרת סיכון מדווחת (מסכן חיים?)
                      </label>
                      <select
                        value={cond.life_threatening}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            life_threatening: e.target.value as MedicalAnswerValue,
                          })
                        }
                        className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
                      >
                        {ANSWER_OPTIONS.map((v) => (
                          <option key={v} value={v}>
                            {ANSWER_VALUE_LABELS[v]}
                          </option>
                        ))}
                      </select>
                      </div>
                    </FieldCompletionMark>
                      );
                    })()}
                    <div className="space-y-2">
                      <label className="mb-1 block text-xs font-bold text-gray-700">
                        מקור מקושר לחומרת הסיכון (לא רק «מסמך»)
                      </label>
                      <select
                        value={cond.risk_source_kind || ""}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            risk_source_kind: (e.target.value || null) as
                              | "parent_report"
                              | "medical_document"
                              | "documented_completion"
                              | null,
                          })
                        }
                        className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
                      >
                        <option value="">סוג מקור…</option>
                        <option value="parent_report">דיווח הורה / שאלון</option>
                        <option value="medical_document">מסמך רפואי מזוהה</option>
                        <option value="documented_completion">השלמה מתועדת</option>
                      </select>
                      <Input
                        value={cond.risk_determination_source || ""}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            risk_determination_source: e.target.value,
                          })
                        }
                        placeholder="תיאור מזהה — למשל: שיחת אם · שאלון 10/01"
                      />
                      <Input
                        type="date"
                        value={cond.risk_source_at || ""}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, { risk_source_at: e.target.value })
                        }
                      />
                      {cond.life_threatening === "not_applicable" &&
                        (cond.condition_kind === "allergy" ? (
                          <p className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-bold text-rose-900">
                            באלרגיה אין פטור מחומרת סיכון. בחרו כן/לא עם מקור מתועד. מסלול חריגים אינו פעיל.
                          </p>
                        ) : (
                          <Input
                            className="!py-2 text-xs"
                            value={cond.na_reasons?.risk_severity || ""}
                            onChange={(e) =>
                              updateConditionLocal(cond.id, {
                                na_reasons: {
                                  ...(cond.na_reasons || {}),
                                  risk_severity: e.target.value,
                                },
                              })
                            }
                            placeholder="נימוק ל«לא רלוונטי» (חובה)"
                          />
                        ))}
                    </div>
                  </div>

                  <div
                    id={COMPLETION_FOCUS.exposure(cond.id)}
                    className={highlightClass(COMPLETION_FOCUS.exposure(cond.id))}
                  >
                    {(() => {
                      const m = markFor(
                        ["missing_exposure_modes", "exposure_equals_trigger"],
                        COMPLETION_FOCUS.exposure(cond.id),
                      );
                      return (
                    <FieldCompletionMark
                      tone={m.tone}
                      status={m.status}
                      hint={
                        m.hint ||
                        "באלרגיה נדרשות דרכי חשיפה ממקור. שם החומר אינו דרך חשיפה."
                      }
                    >
                      <div>
                        <label className="mb-1 block text-xs font-bold text-gray-700">
                          4. אופן החשיפה (אכילה / מגע / שאיפה / מאמץ — רק לפי המקור; לא להעתיק את שם החומר לכאן)
                        </label>
                        <Input
                          value={cond.exposure_modes || ""}
                          onChange={(e) =>
                            updateConditionLocal(cond.id, { exposure_modes: e.target.value })
                          }
                          placeholder="למשל: אכילה ומגע ישיר — השאר ריק אם לא נמסר"
                        />
                      </div>
                    </FieldCompletionMark>
                      );
                    })()}
                  </div>

                  <div
                    id={COMPLETION_FOCUS.past(cond.id)}
                    className={highlightClass(COMPLETION_FOCUS.past(cond.id))}
                  >
                    {(() => {
                      const m = markFor(["past_events_sparse"], COMPLETION_FOCUS.past(cond.id));
                      return (
                    <FieldCompletionMark
                      tone={m.tone}
                      status={m.status}
                      hint={m.hint || "אם חסרים פרטים מהותיים — השלימו. «לא היו אירועים בעבר» תקינה."}
                    >
                      <div>
                    <label className="mb-1 block text-xs font-bold text-gray-700">
                      5. רקע — אירועים ותסמינים בעבר
                    </label>
                    <Input
                      value={cond.past_events_background || ""}
                      onChange={(e) =>
                        updateConditionLocal(cond.id, { past_events_background: e.target.value })
                      }
                      placeholder="פירוט אירועים ותסמינים בעבר כפי שנמסר מההורה — או «לא היו אירועים»"
                    />
                      </div>
                    </FieldCompletionMark>
                      );
                    })()}
                  </div>

                  <div
                    id={COMPLETION_FOCUS.recognition(cond.id)}
                    className={highlightClass(COMPLETION_FOCUS.recognition(cond.id))}
                  >
                    {(() => {
                      const m = markFor(
                        [
                          "event_recognition_missing",
                          "event_recognition_na_without_reason",
                          "event_recognition_na_not_allowed",
                        ],
                        COMPLETION_FOCUS.recognition(cond.id),
                      );
                      return (
                    <FieldCompletionMark
                      tone={m.tone}
                      status={m.status}
                      hint={
                        m.hint ||
                        "סימנים שהצוות צריך לזהות לפי המקור. יכולת החניך לזהות אינה תנאי."
                      }
                    >
                      <div className="space-y-2">
                        <label className="mb-1 block text-xs font-bold text-gray-700">
                          סימנים לזיהוי אירוע (לצוות)
                        </label>
                        <Input
                          value={cond.event_recognition_signs || ""}
                          onChange={(e) =>
                            updateConditionLocal(cond.id, {
                              event_recognition_signs: e.target.value,
                            })
                          }
                          placeholder="למשל: פריחה, קושי בנשימה — רק לפי מקור"
                        />
                        <select
                          value={cond.event_recognition_status || "required"}
                          onChange={(e) =>
                            updateConditionLocal(cond.id, {
                              event_recognition_status: e.target.value as
                                | "required"
                                | "not_applicable",
                            })
                          }
                          className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
                        >
                          <option value="required">נדרש תיעוד סימנים</option>
                          <option value="not_applicable">לא רלוונטי (עם נימוק)</option>
                        </select>
                        {cond.event_recognition_status === "not_applicable" &&
                          (cond.condition_kind === "allergy" ? (
                            <p className="text-[11px] font-bold text-rose-800">
                              באלרגיה אין פטור מסימני זיהוי. השלימו לפי המקור. מסלול חריגים אינו פעיל.
                            </p>
                          ) : (
                            <Input
                              value={cond.na_reasons?.event_recognition || ""}
                              onChange={(e) =>
                                updateConditionLocal(cond.id, {
                                  na_reasons: {
                                    ...(cond.na_reasons || {}),
                                    event_recognition: e.target.value,
                                  },
                                })
                              }
                              placeholder="נימוק ל«לא רלוונטי»"
                            />
                          ))}
                      </div>
                    </FieldCompletionMark>
                      );
                    })()}
                  </div>

                  <div
                    id={COMPLETION_FOCUS.equipment(cond.id)}
                    className={`space-y-3 ${highlightClass(COMPLETION_FOCUS.equipment(cond.id))}`}
                  >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-gray-700">
                        האם נדרש ציוד רפואי?
                      </label>
                      <select
                        value={cond.equipment_needed}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            equipment_needed: e.target.value as MedicalAnswerValue,
                          })
                        }
                        className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
                      >
                        {ANSWER_OPTIONS.map((v) => (
                          <option key={v} value={v}>
                            {ANSWER_VALUE_LABELS[v]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <FieldCompletionMark
                      tone={
                        hasCompletion("brings_equipment_unclear", COMPLETION_FOCUS.equipment(cond.id))
                          ? "advisory"
                          : null
                      }
                      hint="לא ברור מי מביא את הציוד. לא חובה לפרסום."
                    >
                      <div>
                      <label className="mb-1 block text-xs font-bold text-gray-700">
                        האם מביאה ציוד אישי?
                      </label>
                      <select
                        value={cond.brings_own_equipment}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            brings_own_equipment: e.target.value as MedicalAnswerValue,
                          })
                        }
                        className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
                      >
                        {ANSWER_OPTIONS.map((v) => (
                          <option key={v} value={v}>
                            {ANSWER_VALUE_LABELS[v]}
                          </option>
                        ))}
                      </select>
                      </div>
                    </FieldCompletionMark>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-gray-700">
                        סייעת צמודה בביה״ס (דיווח הורה)
                      </label>
                      <select
                        value={cond.school_aide || "not_provided"}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            school_aide: e.target.value as MedicalAnswerValue,
                          })
                        }
                        className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
                      >
                        {ANSWER_OPTIONS.map((v) => (
                          <option key={v} value={v}>
                            {ANSWER_VALUE_LABELS[v]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-gray-700">
                        יודעת לזהות התחלת תסמינים/מצוקה (דיווח הורה)
                      </label>
                      <select
                        value={cond.recognizes_symptoms || "not_provided"}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            recognizes_symptoms: e.target.value as MedicalAnswerValue,
                          })
                        }
                        className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
                      >
                        {ANSWER_OPTIONS.map((v) => (
                          <option key={v} value={v}>
                            {ANSWER_VALUE_LABELS[v]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div id={COMPLETION_FOCUS.prevention(cond.id)}>
                  {(() => {
                    const m = markFor(
                      [
                        "prevention_missing",
                        "prevention_not_needed_undocumented",
                      ],
                      COMPLETION_FOCUS.prevention(cond.id),
                    );
                    const equipMark = markFor(
                      [
                        "equipment_details_missing",
                        "equipment_needed_unclear",
                        "equipment_na_without_reason",
                      ],
                      COMPLETION_FOCUS.equipment(cond.id),
                    );
                    const tone = m.tone || equipMark.tone;
                    const status = m.status || equipMark.status;
                    return (
                  <FieldCompletionMark
                    tone={tone}
                    status={status}
                    hint={
                      m.hint ||
                      equipMark.hint ||
                      "מלאו מניעה/היערכות ממקור, או תעדו שאין צורך. אם נדרש ציוד — פרטו מה, מי מביא, היכן ומי בודק."
                    }
                  >
                    <div className="space-y-2">
                    <label className="mb-1 block text-xs font-bold text-gray-700">
                      6. מניעה והיערכות — נוסח מקור + טיוטות לבדיקה (לא הנחיה מאושרת אוטומטית)
                    </label>
                    <select
                      value={cond.prevention_status || "required"}
                      onChange={(e) =>
                        updateConditionLocal(cond.id, {
                          prevention_status: e.target.value as
                            | "required"
                            | "not_needed"
                            | "not_applicable",
                        })
                      }
                      className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
                    >
                      <option value="required">נדרשת מניעה/היערכות</option>
                      <option value="not_needed">אין צורך מיוחד (עם נימוק/מקור)</option>
                      <option value="not_applicable">לא רלוונטי (עם נימוק)</option>
                    </select>
                    {(cond.prevention_status === "not_needed" ||
                      cond.prevention_status === "not_applicable") && (
                      <Input
                        value={cond.na_reasons?.prevention || ""}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            na_reasons: {
                              ...(cond.na_reasons || {}),
                              prevention: e.target.value,
                            },
                          })
                        }
                        placeholder="נימוק/מקור ל«אין צורך» או «לא רלוונטי»"
                      />
                    )}
                    <Input
                      value={cond.prevention_and_equipment || ""}
                      onChange={(e) =>
                        updateConditionLocal(cond.id, {
                          prevention_and_equipment: e.target.value,
                        })
                      }
                      placeholder="נוסח הורה / טיוטה לבדיקה — לא לאשר כהנחיה בלי בדיקה"
                    />
                    {(cond.prevention_and_equipment || "").includes("טיוטה לבדיקה") && (
                      <p className="mt-1 text-[11px] font-bold text-amber-800">
                        יש שורות טיוטה המקושרות למקור — יש לאשר או לערוך לפני פרסום מסמך צוות.
                      </p>
                    )}
                    {cond.equipment_needed === "yes" && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Input
                          value={cond.equipment_description || ""}
                          onChange={(e) =>
                            updateConditionLocal(cond.id, {
                              equipment_description: e.target.value,
                            })
                          }
                          placeholder="מהו הציוד/הטיפול שנמסר שנדרש"
                        />
                        <Input
                          value={cond.equipment_availability_checker || ""}
                          onChange={(e) =>
                            updateConditionLocal(cond.id, {
                              equipment_availability_checker: e.target.value,
                            })
                          }
                          placeholder="מי אחראי לוודא זמינות (סידור ארגוני)"
                        />
                        <Input
                          value={cond.equipment_location || ""}
                          onChange={(e) =>
                            updateConditionLocal(cond.id, { equipment_location: e.target.value })
                          }
                          placeholder="הערה אופציונלית לתכנון — מיקום באירוע אינו תנאי לפרסום מסמך"
                        />
                        <Input
                          value={cond.equipment_training_plan || ""}
                          onChange={(e) =>
                            updateConditionLocal(cond.id, {
                              equipment_training_plan: e.target.value,
                            })
                          }
                          placeholder="היערכות להכשרה/הוראות שימוש (אם נדרש)"
                        />
                      </div>
                    )}
                    </div>
                  </FieldCompletionMark>
                    );
                  })()}
                  </div>
                  </div>

                  <div
                    id={COMPLETION_FOCUS.notes(cond.id)}
                    className={highlightClass(COMPLETION_FOCUS.notes(cond.id))}
                  >
                  {(() => {
                    const m = markFor(["unassigned_notes"], COMPLETION_FOCUS.notes(cond.id));
                    return (
                  <FieldCompletionMark
                    tone={m.tone}
                    status={m.status}
                    hint={m.hint || "הערות חופשיות ממתינות לשיוך. לא חובה לפרסום."}
                  >
                  <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-800">
                    <p className="font-black text-gray-900">לבדיקה לפני אישור — מידע מהורה</p>
                    <ul className="mt-1 space-y-0.5">
                      <li>
                        סייעת בביה״ס:{" "}
                        {labelOrFallback(
                          ANSWER_VALUE_LABELS,
                          cond.school_aide || "not_provided",
                          cond.school_aide || "לא נמסר",
                        )}
                      </li>
                      <li>
                        זיהוי תסמינים/מצוקה:{" "}
                        {labelOrFallback(
                          ANSWER_VALUE_LABELS,
                          cond.recognizes_symptoms || "not_provided",
                          cond.recognizes_symptoms || "לא נמסר",
                        )}
                      </li>
                      <li>
                        הערות הורה:{" "}
                        {cond.notes_raw?.trim()
                          ? cond.notes_raw
                          : "∅ — לא נמסרו הערות (נשאר חסר)"}
                      </li>
                    </ul>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {cond.notes_raw?.trim() &&
                        !(
                          (cond.prevention_and_equipment || "").includes(cond.notes_raw.trim()) ||
                          (cond.past_events_background || "").includes(cond.notes_raw.trim()) ||
                          (cond.symptom_instructions || "").includes(cond.notes_raw.trim())
                        ) && (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              className="!px-2 !py-1 text-[11px]"
                              onClick={() =>
                                updateConditionLocal(cond.id, {
                                  prevention_and_equipment: [
                                    cond.prevention_and_equipment || "",
                                    `הערות הורה (לאחר בדיקה, לכלול במסמך): ${cond.notes_raw}`,
                                  ]
                                    .filter((p) => p.trim())
                                    .join(" · "),
                                })
                              }
                            >
                              שייך למניעה וציוד
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              className="!px-2 !py-1 text-[11px]"
                              onClick={() =>
                                updateConditionLocal(cond.id, {
                                  past_events_background: [
                                    cond.past_events_background || "",
                                    `הערות הורה (לאחר בדיקה): ${cond.notes_raw}`,
                                  ]
                                    .filter((p) => p.trim())
                                    .join(" · "),
                                })
                              }
                            >
                              שייך לרקע/אירועים
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              className="!px-2 !py-1 text-[11px]"
                              onClick={() =>
                                updateConditionLocal(cond.id, {
                                  symptom_instructions: [
                                    cond.symptom_instructions || "",
                                    `הערות הורה (לאחר בדיקה — לא הנחיה רפואית חדשה): ${cond.notes_raw}`,
                                  ]
                                    .filter((p) => p.trim())
                                    .join(" · "),
                                  symptom_instructions_origin: "הערות הורה (לאחר בדיקת צוות)",
                                })
                              }
                            >
                              שייך להנחיות תסמינים
                            </Button>
                          </>
                        )}
                      {(cond.recognizes_symptoms === "yes" ||
                        cond.recognizes_symptoms === "no") &&
                        !(cond.prevention_and_equipment || "").includes("זיהוי") && (
                          <Button
                            type="button"
                            variant="secondary"
                            className="!px-2 !py-1 text-[11px]"
                            onClick={() =>
                              updateConditionLocal(cond.id, {
                                prevention_and_equipment: [
                                  cond.prevention_and_equipment || "",
                                  `זיהוי תסמינים/מצוקה (לאחר בדיקה): ${ANSWER_VALUE_LABELS[cond.recognizes_symptoms || "not_provided"]}`,
                                ]
                                  .filter((p) => p.trim())
                                  .join(" · "),
                              })
                            }
                          >
                            כלול זיהוי תסמינים במסמך
                          </Button>
                        )}
                    </div>
                  </div>
                  </FieldCompletionMark>
                    );
                  })()}
                  </div>

                  <div
                    id={COMPLETION_FOCUS.action(cond.id)}
                    className={`grid gap-3 sm:grid-cols-2 ${highlightClass(COMPLETION_FOCUS.action(cond.id))}`}
                  >
                    {(() => {
                      const m = markFor(
                        [
                          "action_instructions_missing",
                          "action_instructions_source_incomplete",
                          "action_instructions_source_missing",
                          "action_instructions_na_without_reason",
                          "action_instructions_na_not_allowed",
                        ],
                        COMPLETION_FOCUS.action(cond.id),
                      );
                      return (
                    <FieldCompletionMark
                      tone={m.tone}
                      status={m.status}
                      hint={
                        m.hint ||
                        "הנחיות פעולה ממקור בלבד, עם ציון מקור. אין לייצר טיפול או מינונים."
                      }
                    >
                    <div>
                      <label className="mb-1 block text-xs font-bold text-gray-700">
                        7. הנחיות שנמסרו במקרה של הופעת תסמינים (אין להמציא הוראות)
                      </label>
                      <Input
                        value={cond.symptom_instructions || ""}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            symptom_instructions: e.target.value,
                          })
                        }
                        placeholder="רק הנחיות שנמסרו מההורה או מרופא"
                      />
                    </div>
                    </FieldCompletionMark>
                      );
                    })()}
                    <div>
                      <label className="mb-1 block text-xs font-bold text-gray-700">
                        מקור ההנחיה (חובה לציין מקור הורה או מסמך — בנפרד)
                      </label>
                      <Input
                        value={cond.symptom_instructions_origin || ""}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            symptom_instructions_origin: e.target.value,
                          })
                        }
                        placeholder="למשל: מכתב אלרגולוג / שיחה עם האם"
                      />
                      <select
                        value={cond.action_instructions_source_kind || ""}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            action_instructions_source_kind: (e.target.value || null) as
                              | "parent_said"
                              | "from_document"
                              | "other"
                              | null,
                          })
                        }
                        className="mt-2 w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
                      >
                        <option value="">סוג מקור…</option>
                        <option value="parent_said">דיווח הורה</option>
                        <option value="from_document">מסמך רפואי</option>
                        <option value="other">אחר</option>
                      </select>
                      <Input
                        type="date"
                        className="mt-2 !py-2 text-xs"
                        value={cond.action_instructions_source_at || ""}
                        onChange={(e) =>
                          updateConditionLocal(cond.id, {
                            action_instructions_source_at: e.target.value,
                          })
                        }
                      />
                      <p className="mt-1 text-[10px] text-gray-500">
                        נדרשים סוג מקור, מועד מקור, ותיאור מזהה — לא רק המילה «מסמך».
                      </p>
                    </div>
                  </div>

                  <div
                    id={COMPLETION_FOCUS.support(cond.id)}
                    className={highlightClass(COMPLETION_FOCUS.support(cond.id))}
                  >
                    {(() => {
                      const m = markFor(
                        [
                          "activity_support_missing",
                          "activity_support_decision_required",
                        ],
                        COMPLETION_FOCUS.support(cond.id),
                      );
                      return (
                    <FieldCompletionMark
                      tone={m.tone}
                      status={m.status}
                      hint={
                        m.hint ||
                        "אם דווחה סייעת בביה״ס — הכרעה מתועדת «נדרשת» או «לא נדרשת». אין הסקה אוטומטית."
                      }
                    >
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-bold text-gray-700">
                            נדרשת השגחה/סיוע בפעילות?
                          </label>
                          <select
                            value={cond.activity_support_needed || "not_provided"}
                            onChange={(e) =>
                              updateConditionLocal(cond.id, {
                                activity_support_needed: e.target.value as MedicalAnswerValue,
                              })
                            }
                            className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-xs font-bold text-gray-800"
                          >
                            {ANSWER_OPTIONS.map((v) => (
                              <option key={v} value={v}>
                                {ANSWER_VALUE_LABELS[v]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <Input
                          label="פירוט השגחה/סיוע בפעילות"
                          className="!py-2 text-xs"
                          value={cond.activity_support_notes || ""}
                          onChange={(e) =>
                            updateConditionLocal(cond.id, {
                              activity_support_notes: e.target.value,
                            })
                          }
                          placeholder="מה נדרש ומי אחראי"
                        />
                      </div>
                    </FieldCompletionMark>
                      );
                    })()}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-gray-700">
                      תיעוד מקור ההשלמה (שיחה / מסמך)
                    </label>
                    <Input
                      value={cond.completion_basis || ""}
                      onChange={(e) =>
                        updateConditionLocal(cond.id, { completion_basis: e.target.value })
                      }
                      placeholder="על סמך איזו שיחה או אסמכתה בוצע העדכון"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span
                      className={`text-[11px] font-bold ${
                        (savedCondMsg[cond.id] || "").startsWith("שמירה נכשלה")
                          ? "text-rose-700"
                          : "text-emerald-800"
                      }`}
                    >
                      {savedCondMsg[cond.id] || ""}
                    </span>
                    <Button
                      type="button"
                      className="!px-3 !py-1.5 text-xs"
                      icon={<Save size={13} />}
                      disabled={savingCondId === cond.id}
                      onClick={() => void saveConditionSections(cond)}
                    >
                      {savingCondId === cond.id ? "שומר..." : "שמור סעיפי מצב זה"}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Right: Publish Preconditions & Documented Verifications */}
          <aside className="space-y-3 rounded-2xl border border-border-subtle bg-white p-4">
            <h2 className="text-sm font-black text-brand-dark">
              תנאי פרסום ותיעוד אימותים
            </h2>

            {/* 1. Share consent */}
            {(() => {
              const m = markFor(["share_status_not_granted"], COMPLETION_FOCUS.share);
              return (
            <div
              id={COMPLETION_FOCUS.share}
              className={`rounded-xl border border-gray-200 p-3 space-y-2 text-xs ${highlightClass(COMPLETION_FOCUS.share)}`}
            >
              <FieldCompletionMark
                tone={m.tone}
                status={m.status}
                hint={m.hint || "נדרש אישור שיתוף מתועד: מקור, מועד, מול מי ומה אושר."}
              >
              <div className="space-y-2">
              <p className="font-bold text-gray-800">
                סטטוס נוכחי: {SHARE_STATUS_LABELS[shareStatus]}
              </p>
              <VerificationRecordForm
                purpose="share"
                value={shareRecord}
                onChange={(next) => {
                  setShareFormError("");
                  setShareFormOk("");
                  setShareRecord(next);
                }}
                reports={initialFile.reports}
                documentedAt={shareStatus === "granted" ? shareVerifiedAt : null}
                highlightMissing={shareStatus !== "granted" || Boolean(shareFormError)}
              />
              <Button
                type="button"
                className="!px-3 !py-1.5 text-xs"
                isLoading={shareSaving}
                disabled={shareSaving || access.loading}
                onClick={() => void saveShareStatus("granted")}
              >
                תעד אישור שיתוף
              </Button>
              {shareFormError ? (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-800">
                  {shareFormError}
                </p>
              ) : null}
              {shareFormOk ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-900">
                  {shareFormOk}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-1.5">
                {(["not_granted", "needs_review", "unclear"] as MedicalShareStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={shareSaving || access.loading}
                    onClick={() => void saveShareStatus(st)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                      shareStatus === st
                        ? "bg-gray-900 text-white"
                        : "border border-gray-200 bg-white text-gray-600"
                    }`}
                  >
                    {SHARE_STATUS_LABELS[st]}
                  </button>
                ))}
              </div>
              </div>
              </FieldCompletionMark>
            </div>
              );
            })()}

            {/* 2. Freshness */}
            {(() => {
              const m = markFor(["freshness_not_verified"], COMPLETION_FOCUS.freshness);
              return (
            <div
              id={COMPLETION_FOCUS.freshness}
              className={`rounded-xl border border-gray-200 p-3 space-y-2 text-xs ${highlightClass(COMPLETION_FOCUS.freshness)}`}
            >
              <FieldCompletionMark
                tone={m.tone}
                status={m.status}
                hint={m.hint || "נדרש אימות עדכניות מתועד: מקור, מועד, מול מי ומה אומת."}
              >
              <div className="space-y-2">
              <p className="font-bold text-gray-800">
                סטטוס נוכחי: {FRESHNESS_STATUS_LABELS[freshnessStatus]}
              </p>
              <VerificationRecordForm
                purpose="freshness"
                value={freshnessRecord}
                onChange={(next) => {
                  setFreshnessFormError("");
                  setFreshnessFormOk("");
                  setFreshnessRecord(next);
                }}
                reports={initialFile.reports}
                documentedAt={
                  freshnessStatus === "verified_with_parent" ? freshnessVerifiedAt : null
                }
                highlightMissing={
                  freshnessStatus !== "verified_with_parent" ||
                  !freshnessVerifiedAt ||
                  Boolean(freshnessFormError)
                }
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  className="!px-3 !py-1.5 text-xs"
                  isLoading={freshnessSaving}
                  disabled={freshnessSaving || access.loading}
                  onClick={() => void saveFreshness("verified_with_parent")}
                >
                  תעד אימות עדכניות
                </Button>
                {freshnessStatus === "verified_with_parent" && (
                  <button
                    type="button"
                    className="text-[11px] font-bold text-gray-500 underline"
                    disabled={freshnessSaving || access.loading}
                    onClick={() => void saveFreshness("needs_update")}
                  >
                    סמן כדורש עדכון
                  </button>
                )}
              </div>
              {freshnessFormError ? (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-800">
                  {freshnessFormError}
                </p>
              ) : null}
              {freshnessFormOk ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-900">
                  {freshnessFormOk}
                </p>
              ) : null}
              </div>
              </FieldCompletionMark>
            </div>
              );
            })()}

            {/* 3. Contacts */}
            {(() => {
              const m = markFor(
                ["no_verified_contact", "alternate_contact_suggested"],
                COMPLETION_FOCUS.contacts,
              );
              return (
            <div
              id={COMPLETION_FOCUS.contacts}
              className={`rounded-xl border border-gray-200 p-3 space-y-2 text-xs ${highlightClass(COMPLETION_FOCUS.contacts)}`}
            >
              <FieldCompletionMark
                tone={m.tone}
                status={m.status}
                hint={m.hint || "נדרש לפחות איש קשר אחד מאומת."}
              >
              <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-bold text-gray-800">אנשי קשר לחירום</p>
                <button
                  type="button"
                  className="text-[11px] font-bold text-brand-cyan underline"
                  onClick={() => setAddContactOpen((v) => !v)}
                >
                  {addContactOpen ? "סגור" : "+ הוסף מאומת"}
                </button>
              </div>

              {addContactOpen && (
                <div className="space-y-1.5 rounded-lg border border-cyan-100 bg-cyan-50/40 p-2.5">
                  <FieldCompletionMark
                    tone={contactGapTone === "blocking" && !newContactDraft.name.trim() ? "blocking" : null}
                    hint="חסר שם מלא של איש הקשר."
                  >
                    <Input
                      value={newContactDraft.name}
                      onChange={(e) => setNewContactDraft((p) => ({ ...p, name: e.target.value }))}
                      placeholder="שם מלא"
                    />
                  </FieldCompletionMark>
                  <FieldCompletionMark
                    tone={contactGapTone === "blocking" && !newContactDraft.relation.trim() ? "blocking" : null}
                    hint="חסרה קרבה."
                  >
                    <Input
                      value={newContactDraft.relation}
                      onChange={(e) => setNewContactDraft((p) => ({ ...p, relation: e.target.value }))}
                      placeholder="קרבה (אם / אב)"
                    />
                  </FieldCompletionMark>
                  <FieldCompletionMark
                    tone={
                      contactGapTone === "blocking" &&
                      !isValidPhoneForPublish(newContactDraft.phone)
                        ? "blocking"
                        : null
                    }
                    hint="נדרש טלפון תקין (9–15 ספרות)."
                  >
                    <Input
                      value={newContactDraft.phone}
                      onChange={(e) => setNewContactDraft((p) => ({ ...p, phone: e.target.value }))}
                      placeholder="טלפון"
                      dir="ltr"
                    />
                  </FieldCompletionMark>
                  <VerificationRecordForm
                    purpose="contact"
                    value={newContactDraft.verification}
                    onChange={(verification) =>
                      setNewContactDraft((p) => ({ ...p, verification }))
                    }
                    reports={initialFile.reports}
                    highlightMissing={contactGapTone === "blocking"}
                  />
                  <Button
                    type="button"
                    className="!px-3 !py-1 text-xs"
                    onClick={() => void submitAddContact()}
                  >
                    שמור איש קשר מאומת
                  </Button>
                </div>
              )}

              <ul className="space-y-1.5">
                {contacts.map((c) => {
                  const ok = isContactVerifiedForPublish(c);
                  const editing = editingContactId === c.id;
                  return (
                    <li key={c.id} className="rounded-lg bg-gray-50 p-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-gray-800">
                          {c.name || "שם חסר"} ({c.relation || "קרבה חסרה"})
                        </span>
                        <span dir="ltr" className="font-mono text-[11px] text-gray-600">
                          {c.phone}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"
                          }`}
                        >
                          {ok ? "מאומת מול הורה" : "טרם אומת מול הורה"}
                        </span>
                        <button
                          type="button"
                          className="text-[11px] font-bold text-brand-cyan underline"
                          onClick={() => {
                            if (editing) {
                              setEditingContactId(null);
                            } else {
                              setEditingContactId(c.id);
                              setContactEditDraft({
                                name: c.name || "",
                                relation: c.relation || "",
                                phone: c.phone || "",
                                verification: parseVerificationRecord(c.verification_basis),
                              });
                            }
                          }}
                        >
                          {editing ? "ביטול" : "אמת / ערוך"}
                        </button>
                      </div>
                      {editing && (
                        <div className="space-y-1.5 border-t border-gray-200 pt-1.5">
                          <FieldCompletionMark
                            tone={!contactEditDraft.name.trim() ? contactGapTone : null}
                            hint="חסר שם מלא של איש הקשר."
                          >
                            <Input
                              value={contactEditDraft.name}
                              onChange={(e) =>
                                setContactEditDraft((p) => ({ ...p, name: e.target.value }))
                              }
                              placeholder="שם מלא"
                            />
                          </FieldCompletionMark>
                          <FieldCompletionMark
                            tone={!contactEditDraft.relation.trim() ? contactGapTone : null}
                            hint="חסרה קרבה."
                          >
                            <Input
                              value={contactEditDraft.relation}
                              onChange={(e) =>
                                setContactEditDraft((p) => ({ ...p, relation: e.target.value }))
                              }
                              placeholder="קרבה"
                            />
                          </FieldCompletionMark>
                          <FieldCompletionMark
                            tone={
                              !isValidPhoneForPublish(contactEditDraft.phone) ? contactGapTone : null
                            }
                            hint="נדרש טלפון תקין (9–15 ספרות)."
                          >
                            <Input
                              value={contactEditDraft.phone}
                              onChange={(e) =>
                                setContactEditDraft((p) => ({ ...p, phone: e.target.value }))
                              }
                              placeholder="טלפון"
                              dir="ltr"
                            />
                          </FieldCompletionMark>
                          <VerificationRecordForm
                            purpose="contact"
                            value={contactEditDraft.verification}
                            onChange={(verification) =>
                              setContactEditDraft((p) => ({ ...p, verification }))
                            }
                            reports={initialFile.reports}
                            documentedAt={c.verified_at}
                            highlightMissing={!ok}
                          />
                          <Button
                            type="button"
                            className="!px-3 !py-1 text-xs"
                            onClick={() => void submitVerifyContact(c.id)}
                          >
                            תעד אימות איש קשר
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              </div>
              </FieldCompletionMark>
            </div>
              );
            })()}

            {/* 4. Open blocking flags */}
            <div
              id={COMPLETION_FOCUS.flags}
              className={`rounded-xl border border-amber-200 bg-amber-50/40 p-3 space-y-2 text-xs ${highlightClass(COMPLETION_FOCUS.flags)}`}
            >
              <p className="font-bold text-amber-950">
                4. חוסרים חוסמים פתוחים ({openBlockingFlags.length})
              </p>
              {openBlockingFlags.length === 0 ? (
                <p className="text-emerald-800 font-bold">אין חוסרים חוסמים פתוחים.</p>
              ) : (
                <ul className="space-y-2">
                  {openBlockingFlags.map((f) => (
                    <li
                      key={f.id}
                      id={COMPLETION_FOCUS.flag(f.id)}
                      className={`rounded-lg border border-amber-200 bg-white p-2 space-y-1.5 ${highlightClass(COMPLETION_FOCUS.flag(f.id))}`}
                    >
                      <div className="font-bold text-gray-800">
                        {labelOrFallback(FLAG_CODE_LABELS, f.code, f.code)}
                      </div>
                      <div className="text-[11px] text-gray-600">{f.explanation}</div>
                      <FieldCompletionMark
                        tone={!(flagResolutionDrafts[f.id] || "").trim() ? "blocking" : null}
                        hint="חסר תיעוד פתרון לסגירת החוסר."
                      >
                        <Input
                          value={flagResolutionDrafts[f.id] || ""}
                          onChange={(e) =>
                            setFlagResolutionDrafts((p) => ({ ...p, [f.id]: e.target.value }))
                          }
                          placeholder="תיעוד הפתרון לסגירת החוסר (חובה)"
                        />
                      </FieldCompletionMark>
                      <Button
                        type="button"
                        variant="outline"
                        className="!px-2.5 !py-1 text-[11px]"
                        onClick={() => void resolveFlag(f.id)}
                      >
                        סגור חוסר עם תיעוד
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <Button type="button" className="w-full" onClick={() => goToStep(3)}>
              עבור לצעד 3: תצוגה מקדימה ואישור
            </Button>
          </aside>
        </section>
      )}

      {/* STEP 3: Preview & Approve (Shared Printable A4 Component) */}
      {step === 3 && (
        <section className="space-y-4">
          <div className="mx-auto max-w-[210mm] rounded-2xl border border-border-subtle bg-white p-4 space-y-3 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-black text-brand-dark">
                צעד 3: תצוגה מקדימה סופית ואישור המסמך
              </h2>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="!px-3 !py-1.5 text-xs"
                  onClick={() => goToStep(2)}
                >
                  חזרה לעריכה
                </Button>
                {durable && access.capabilities.approve && isPublished && approvedSnapshotData && (
                  <Button
                    type="button"
                    variant={showApprovedSheet ? "primary" : "outline"}
                    className="!px-3 !py-1.5 text-xs"
                    onClick={() => {
                      setForceShowApproved(true);
                      setPreviewData(null);
                    }}
                  >
                    גרסה מאושרת (PDF)
                  </Button>
                )}
                {durable && access.capabilities.approve && (
                  <Button
                    type="button"
                    variant="outline"
                    className="!px-3 !py-1.5 text-xs"
                    disabled={previewLoading}
                    onClick={() => void loadApprovePreview()}
                  >
                    {previewLoading
                      ? "טוען..."
                      : isPublished
                        ? "הצג טיוטה לאישור מחדש"
                        : "רענן תצוגה מקדימה"}
                  </Button>
                )}
                {durable &&
                  access.capabilities.approve &&
                  previewData &&
                  !(isPublished && !hasPendingUpdate && showApprovedSheet) && (
                  <Button
                    type="button"
                    variant="primary"
                    className="!px-3.5 !py-1.5 text-xs"
                    disabled={publishing || previewData.publish_blockers.length > 0}
                    onClick={() => void confirmApproveAndPublish()}
                    icon={<CheckCircle2 size={14} />}
                  >
                    {publishing
                      ? "מאשר ומפרסם..."
                      : isPublished
                        ? "אשר ופרסם גרסה מעודכנת"
                        : "אשר ופרסם (פתח הפקת PDF)"}
                  </Button>
                )}
                {durable && access.capabilities.approve && isPublished && (
                  <Button
                    type="button"
                    variant="outline"
                    className="!px-3 !py-1.5 text-xs text-rose-700 border-rose-200"
                    onClick={() => setUnpublishOpen((v) => !v)}
                  >
                    הסרה מפרסום
                  </Button>
                )}
              </div>
            </div>

            {showApprovedSheet && (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900">
                מוצגת הגרסה המאושרת והמפורסמת — הפקת PDF זמינה. תנאי האישור לא עוקפים.
              </p>
            )}

            {durable && unpublishOpen && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-2">
                <p className="text-xs font-bold text-rose-900">הסרת כרטיס מפרסום (נדרש נימוק)</p>
                <Input
                  value={unpublishReason}
                  onChange={(e) => setUnpublishReason(e.target.value)}
                  placeholder="למשל: נדרש בירור מחודש מול ההורה"
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    className="!px-3 !py-1.5 text-xs"
                    disabled={publishing}
                    onClick={() => void confirmUnpublish()}
                  >
                    אשר הסרה מפרסום
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="!px-3 !py-1.5 text-xs"
                    onClick={() => setUnpublishOpen(false)}
                  >
                    ביטול
                  </Button>
                </div>
              </div>
            )}

            {conditions.some((c) => c.notes_raw?.trim() || (c.prevention_and_equipment || "").includes("טיוטה לבדיקה")) && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-gray-800">
                <p className="font-black text-amber-950">לבדיקה לפני אישור המסמך</p>
                <ul className="mt-1 list-disc space-y-1 pr-4">
                  {conditions.map((c) => (
                    <li key={`review-${c.id}`}>
                      <span className="font-bold">
                        {labelOrFallback(CONDITION_KIND_LABELS, c.condition_kind, c.condition_kind)}:
                      </span>{" "}
                      {c.notes_raw?.trim()
                        ? `הערות הורה — ${c.notes_raw}`
                        : "אין הערות הורה"}
                      {(c.prevention_and_equipment || "").includes("טיוטה לבדיקה")
                        ? " · יש טיוטות נגזרות שממתינות לבדיקה"
                        : ""}
                      {c.recognizes_symptoms && c.recognizes_symptoms !== "not_provided"
                        ? ` · זיהוי תסמינים: ${ANSWER_VALUE_LABELS[c.recognizes_symptoms]}`
                        : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {previewData && previewData.publish_blockers.length > 0 && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-950 space-y-1">
                <p className="flex items-center gap-1.5 font-black">
                  <AlertCircle size={14} />
                  לא ניתן לפרסם — יש להשלים לפני פרסום ({previewData.publish_blockers.length}):
                </p>
                <ul className="list-disc pr-5 space-y-0.5">
                  {previewData.publish_blockers.map((b) => (
                    <li key={b.code}>
                      {b.message}
                      {b.flags && b.flags.length > 0 && (
                        <span> ({b.flags.map((f) => f.explanation).join(" · ")})</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {sheetDataForPreview ? (
            <MedicalPreparationSheet data={sheetDataForPreview} />
          ) : (
            <div className="mx-auto max-w-[210mm] rounded-2xl border border-border-subtle bg-white p-6 text-center text-sm text-gray-500">
              {previewLoading
                ? "טוען תצוגה מקדימה מהמסד..."
                : "לחץ על ״רענן תצוגה מקדימה״ כדי לטעון את המסמך מהמסד."}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
