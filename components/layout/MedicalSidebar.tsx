"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { ClipboardList, FileHeart, LogOut, Shield, X, IdCard, Upload } from "lucide-react";

type MedicalSidebarProps = {
  isOpen?: boolean;
  onClose?: () => void;
  showCards?: boolean;
  showGrants?: boolean;
  showIntake?: boolean;
};

export function MedicalSidebar({
  isOpen = true,
  onClose,
  showCards = false,
  showGrants = false,
  showIntake = true,
}: MedicalSidebarProps) {
  const pathname = usePathname();

  const items = [
    { label: "תיקים לטיפול", href: "/medical", icon: ClipboardList, exact: true, show: showIntake },
    { label: "ייבוא שאלונים", href: "/medical/import", icon: Upload, show: showIntake },
    { label: "כרטיסים מאושרים", href: "/medical/cards", icon: IdCard, show: showCards },
    { label: "ניהול הרשאות", href: "/medical/settings/grants", icon: Shield, show: showGrants },
  ].filter((item) => item.show);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.href = "/";
  };

  return (
    <>
      <div
        className={`fixed inset-0 z-[90] bg-black/60 backdrop-blur-sm transition-opacity duration-300 md:hidden ${
          isOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={onClose}
      />
      <aside
        className={`fixed right-0 top-0 z-[100] flex h-screen w-56 flex-col border-l border-gray-200 bg-white shadow-2xl transition-transform duration-300 md:z-40 md:translate-x-0 md:shadow-none ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="relative flex h-24 flex-col items-center justify-center border-b border-gray-100 p-4">
          <button
            onClick={onClose}
            className="absolute left-3 top-3 rounded-lg bg-gray-50 p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500 md:hidden"
            aria-label="סגור"
          >
            <X size={20} />
          </button>
          <div className="relative mt-1 flex h-10 w-full items-center justify-center md:h-12">
            <Image src="/logo.png" alt="נוער חב״ד" fill className="object-contain" priority />
          </div>
          <div className="mt-1 flex items-center gap-1 text-[11px] font-bold text-brand-cyan">
            <FileHeart size={12} />
            מידע רפואי
          </div>
        </div>

        <nav className="custom-scrollbar flex-1 space-y-1.5 overflow-y-auto p-3">
          {items.map((item) => {
            const active = item.exact ? pathname === item.href : pathname?.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition-colors ${
                  active ? "bg-cyan-50 text-brand-cyan" : "text-gray-600 hover:bg-gray-50"
                }`}
              >
                <Icon size={16} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-gray-100 p-3">
          <Link
            href="/dashboard"
            className="mb-2 block rounded-xl px-3 py-2 text-xs font-bold text-gray-500 hover:bg-gray-50"
          >
            חזרה למערכת הטיולים
          </Link>
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold text-red-600 hover:bg-red-50"
          >
            <LogOut size={16} />
            התנתקות
          </button>
        </div>
      </aside>
    </>
  );
}
