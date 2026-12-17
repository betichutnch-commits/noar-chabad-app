"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { formatMedicalDate } from "@/lib/medical/labels";
import { CONTINUATION_LIMIT_HE } from "@/lib/medical/parentForm/messages";

type InviteListItem = {
  id: string;
  status: string;
  status_label?: string;
  expires_at: string;
  created_at: string;
  opened_at?: string | null;
  draft_saved_at?: string | null;
  submitted_at?: string | null;
};

export function ParentInvitePanel({ youthId }: { youthId: string }) {
  const [invites, setInvites] = useState<InviteListItem[]>([]);
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [expiresDays, setExpiresDays] = useState("14");
  const [createdLink, setCreatedLink] = useState("");
  const [createdMessage, setCreatedMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/medical/youth/${youthId}/invites`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "טעינת הזמנות נכשלה");
      setInvites(json.invites || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "טעינת הזמנות נכשלה");
    } finally {
      setLoading(false);
    }
  }, [youthId]);

  useEffect(() => {
    void load();
  }, [load]);

  const createInvite = async () => {
    setCreating(true);
    setError("");
    setOkMsg("");
    setCreatedLink("");
    setCreatedMessage("");
    try {
      const res = await fetch(`/api/medical/youth/${youthId}/invites`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expires_in_days: Number(expiresDays) || 14,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "יצירת הזמנה נכשלה");
      setCreatedLink(json.link || "");
      setCreatedMessage(json.message?.body || "");
      setOkMsg(json.note || "הזמנה נוצרה — העתיקו קישור ונוסח לשליחה ידנית");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "יצירת הזמנה נכשלה");
    } finally {
      setCreating(false);
    }
  };

  const revoke = async (inviteId: string) => {
    setError("");
    try {
      const res = await fetch(`/api/medical/youth/${youthId}/invites/${inviteId}/revoke`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "ביטול נכשל");
      setOkMsg("ההזמנה בוטלה");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ביטול נכשל");
    }
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setOkMsg(`${label} הועתק`);
    } catch {
      setError("העתקה נכשלה — סמנו ידנית");
    }
  };

  return (
    <div className="rounded-xl border border-cyan-200 bg-cyan-50/40 p-3 space-y-3 text-xs">
      <div>
        <p className="font-black text-gray-900">הזמנת שאלון הורה מקוון</p>
        <p className="mt-1 text-[11px] text-gray-600">
          קישור אישי אקראי (רק גיבוב במסד), מוגבל בזמן וניתן לביטול. שליחה ידנית בלבד — אין שליחת
          הודעות מהמערכת. הגשה יוצרת דיווח מקור חדש ואינה מפרסמת מסמך.
        </p>
        <p className="mt-1 text-[11px] text-amber-900">{CONTINUATION_LIMIT_HE}</p>
      </div>

      <Input
        label="תוקף (ימים)"
        dir="ltr"
        value={expiresDays}
        onChange={(e) => setExpiresDays(e.target.value)}
        className="!py-2 text-xs"
      />
      <Button
        type="button"
        className="!px-3 !py-1.5 text-xs"
        isLoading={creating}
        onClick={() => void createInvite()}
      >
        יצירת הזמנה + קישור
      </Button>

      {createdLink ? (
        <div className="space-y-2 rounded-lg border border-emerald-200 bg-white p-2">
          <p className="font-bold text-emerald-900">קישור חדש (מוצג פעם אחת לצוות)</p>
          <p className="break-all font-mono text-[11px] text-gray-800" dir="ltr">
            {createdLink}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="!px-2 !py-1 text-[11px]"
              onClick={() => void copy(createdLink, "הקישור")}
            >
              העתקת קישור
            </Button>
            <Button
              type="button"
              variant="outline"
              className="!px-2 !py-1 text-[11px]"
              onClick={() => void copy(createdMessage, "נוסח ההודעה")}
            >
              העתקת נוסח הודעה
            </Button>
          </div>
          <textarea
            readOnly
            className="w-full rounded-lg border border-gray-200 bg-gray-50 p-2 text-[11px]"
            rows={6}
            value={createdMessage}
          />
        </div>
      ) : null}

      {error ? <p className="font-bold text-rose-800">{error}</p> : null}
      {okMsg ? <p className="font-bold text-emerald-900">{okMsg}</p> : null}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <p className="font-bold text-gray-800">מעקב הזמנות</p>
          <button
            type="button"
            className="text-[11px] font-bold text-gray-500 underline"
            onClick={() => void load()}
          >
            רענון
          </button>
        </div>
        {loading ? <p className="text-gray-500">טוען…</p> : null}
        {!loading && invites.length === 0 ? (
          <p className="text-gray-500">אין הזמנות עדיין</p>
        ) : null}
        {invites.map((inv) => (
          <div
            key={inv.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-2"
          >
            <div>
              <p className="font-bold text-gray-900">{inv.status_label || inv.status}</p>
              <p className="text-[11px] text-gray-500">
                נוצרה {formatMedicalDate(inv.created_at)} · תוקף עד{" "}
                {formatMedicalDate(inv.expires_at)}
              </p>
            </div>
            {["created", "opened", "draft"].includes(inv.status) ? (
              <button
                type="button"
                className="text-[11px] font-bold text-rose-700 underline"
                onClick={() => void revoke(inv.id)}
              >
                ביטול
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
