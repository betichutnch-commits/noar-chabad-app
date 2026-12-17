"use client";

import { useEffect, useState } from "react";

type MedicalAccessState = {
  loading: boolean;
  ok: boolean;
  demoMode: boolean;
  persistence: "demo_memory" | "database";
  userId: string | null;
  capabilities: {
    manage_grants: boolean;
    view_full_case: boolean;
    view_staff_card: boolean;
    intake: boolean;
    approve: boolean;
  };
};

const emptyCaps = {
  manage_grants: false,
  view_full_case: false,
  view_staff_card: false,
  intake: false,
  approve: false,
};

export function useMedicalAccess(): MedicalAccessState {
  const [state, setState] = useState<MedicalAccessState>({
    loading: true,
    ok: false,
    demoMode: false,
    persistence: "demo_memory",
    userId: null,
    capabilities: emptyCaps,
  });

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/medical/access", { credentials: "include", cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        setState({
          loading: false,
          ok: Boolean(res.ok && json?.ok),
          demoMode: Boolean(json?.demoMode),
          persistence: json?.persistence === "database" ? "database" : "demo_memory",
          userId: typeof json?.userId === "string" ? json.userId : null,
          capabilities: { ...emptyCaps, ...(json?.capabilities || {}) },
        });
      } catch {
        if (!cancelled) {
          setState({
            loading: false,
            ok: false,
            demoMode: false,
            persistence: "demo_memory",
            userId: null,
            capabilities: emptyCaps,
          });
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
