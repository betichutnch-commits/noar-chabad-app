"use client";

import React, { useEffect, useState } from "react";
import { Menu } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { MedicalSidebar } from "@/components/layout/MedicalSidebar";
import { MedicalDemoSetup } from "@/components/medical/MedicalDemoSetup";
import { useMedicalAccess } from "@/hooks/useMedicalAccess";
import { useUser } from "@/hooks/useUser";
import { Loader2 } from "lucide-react";

export default function MedicalLayout({ children }: { children: React.ReactNode }) {
  const { user } = useUser("/");
  const access = useMedicalAccess();
  const router = useRouter();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (access.loading) return;
    // Pure demo_memory without grant shows setup UI.
    // Database persistence / non-demo: proxy already redirects; keep a soft redirect here.
    const allowSetupShell = access.demoMode && access.persistence !== "database";
    if (!access.ok && !allowSetupShell) {
      router.replace("/dashboard");
    }
  }, [access.loading, access.ok, access.demoMode, access.persistence, router]);

  if (access.loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-base">
        <Loader2 className="animate-spin text-brand-cyan" size={36} />
      </div>
    );
  }

  if (!access.ok && access.demoMode && access.persistence !== "database") {
    return (
      <div className="min-h-screen bg-surface-base text-right font-sans dir-rtl">
        <MedicalDemoSetup userId={access.userId} />
      </div>
    );
  }

  if (!access.ok) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-base">
        <Loader2 className="animate-spin text-brand-cyan" size={36} />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-surface-base text-right font-sans dir-rtl print:static print:min-h-0 print:bg-white">
      <div className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-gray-200 bg-white/95 px-4 shadow-sm backdrop-blur-md md:hidden print:hidden">
        <button
          onClick={() => setIsMobileMenuOpen(true)}
          className="rounded-xl border border-gray-200 bg-gray-50 p-2 text-gray-600"
          aria-label="תפריט"
        >
          <Menu size={20} />
        </button>
        <div className="relative h-8 w-8">
          <Image src="/icon-192.png" alt="Logo" fill className="object-contain" unoptimized />
        </div>
        <span className="text-xs font-bold text-gray-500">
          {user?.user_metadata?.full_name || "משתמש"}
        </span>
      </div>

      <div className="print:hidden">
        <MedicalSidebar
          isOpen={isMobileMenuOpen}
          onClose={() => setIsMobileMenuOpen(false)}
          showIntake={access.capabilities.view_full_case || access.capabilities.intake}
          showCards={access.capabilities.view_staff_card}
          showGrants={access.capabilities.manage_grants}
        />
      </div>

      <main className="min-h-screen max-w-[100vw] overflow-x-hidden md:mr-56 print:static print:mr-0 print:min-h-0 print:max-w-none print:overflow-visible">
        {access.persistence === "database" ? (
          <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-center text-xs font-bold text-emerald-900 md:px-8 print:hidden">
            שמירה במסד הארגון — נתוני בדיקה סינתטיים בלבד.
          </div>
        ) : access.demoMode ? (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-bold text-amber-800 md:px-8 print:hidden">
            מצב דמה פעיל — נתונים סינתטיים בזיכרון בלבד. אין הרשאה אוטומטית מתפקידי הטיולים.
          </div>
        ) : null}
        {children}
      </main>
    </div>
  );
}
