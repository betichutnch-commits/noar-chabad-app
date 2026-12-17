"use client";

import React, { useState } from "react";
import Link from "next/link";

export function MedicalDemoSetup({ userId }: { userId: string | null }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!userId) return;
    try {
      await navigator.clipboard.writeText(userId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="mx-auto max-w-xl p-4 md:p-8">
      <h1 className="text-2xl font-black text-gray-800">הדגמת מידע רפואי — הגדרה</h1>
      <p className="mt-2 text-sm text-gray-600">
        מצב דמה פעיל בשרת, אך המשתמש שלך עדיין לא ברשימת ההרשאות. אין גישה לנתונים אמיתיים.
      </p>
      <div className="mt-6 rounded-3xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
        <p className="font-bold">מזהה המשתמש שלך (לא סוד / לא מפתח)</p>
        <code className="mt-2 block break-all rounded-xl bg-white px-3 py-2 font-mono text-xs text-gray-800">
          {userId || "לא זמין — רענן אחרי התחברות"}
        </code>
        <button
          type="button"
          onClick={copy}
          disabled={!userId}
          className="mt-3 rounded-xl bg-gray-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
        >
          {copied ? "הועתק" : "העתק מזהה"}
        </button>
        <ol className="mt-4 list-decimal space-y-1 pr-5 text-xs">
          <li>
            הדבק ב-<code className="rounded bg-white px-1">.env.local</code> תחת{" "}
            <code className="rounded bg-white px-1">MEDICAL_DEMO_INTAKE_USER_IDS=</code>
          </li>
          <li>
            ודא <code className="rounded bg-white px-1">MEDICAL_DEMO_MODE=1</code> (שרת בלבד)
          </li>
          <li>הפעל מחדש את <code className="rounded bg-white px-1">npm run dev</code></li>
          <li>רענן את הדף — תופיע רשימת תיקי הדמה</li>
        </ol>
      </div>
      <Link href="/dashboard" className="mt-6 inline-block text-sm font-bold text-brand-cyan">
        חזרה למערכת הטיולים
      </Link>
    </div>
  );
}
