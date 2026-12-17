"use client";

import React from "react";
import { MEDICAL_CAPABILITIES } from "@/lib/medical/types";

export default function MedicalGrantsSettingsPage() {
  return (
    <div className="space-y-4 p-4 md:p-8">
      <h1 className="text-2xl font-black text-gray-800">ניהול הרשאות — מידע רפואי</h1>
      <p className="max-w-2xl text-sm text-gray-600">
        הרשאות מפורשות בלבד. תפקיד טיולים / מנהל בטיחות / מנהל טכני אינו מקנה גישה אוטומטית לתוכן רפואי.
        ניהול הרשאות אינו מעניק כשלעצמו צפייה בתיקים. אין להרחיב לעצמך יכולות מעבר לסמכות שהוגדרה.
      </p>

      <div className="rounded-3xl border border-border-subtle bg-white p-5 shadow-sm">
        <h2 className="font-black text-gray-800">יכולות במערכת</h2>
        <ul className="mt-3 list-disc space-y-1 pr-5 text-sm text-gray-700">
          {MEDICAL_CAPABILITIES.map((cap) => (
            <li key={cap} className="font-mono text-xs">
              {cap}
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-gray-500">
          היקף סניף חייב לכלול מחלקה. התאמת סניף לפי מפתח מנורמל — בלי מיזוג אוטומטי של וריאציות כתיב.
        </p>
      </div>

      <div className="rounded-3xl border border-dashed border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
        <p className="font-bold">הענקת הרשאה ראשונית (דמה / בדיקות)</p>
        <ol className="mt-2 list-decimal space-y-1 pr-5 text-xs">
          <li>
            הגדר בשרת בלבד: <code className="rounded bg-white px-1">MEDICAL_DEMO_MODE=1</code>
          </li>
          <li>
            הוסף את מזהה המשתמש (auth user id) ל-
            <code className="rounded bg-white px-1">MEDICAL_DEMO_INTAKE_USER_IDS</code> או{" "}
            <code className="rounded bg-white px-1">MEDICAL_DEMO_ADMIN_USER_IDS</code> (לא משתני{" "}
            <code className="rounded bg-white px-1">NEXT_PUBLIC_*</code>)
          </li>
          <li>
            מצא את ה-UUID דרך <code className="rounded bg-white px-1">/api/medical/access</code> →{" "}
            <code className="rounded bg-white px-1">userId</code> אחרי התחברות
          </li>
          <li>לאחר migration מקומי: הכנסת שורה ל-`medical_user_grants` לחשבון אחר — בלי הענקה לעצמך</li>
        </ol>
      </div>
    </div>
  );
}
