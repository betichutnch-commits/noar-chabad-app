import { normalizeIdentityNumber } from "@/lib/medical/normalize";

export type IncomingReportIdentity = {
  identity_number?: string | null;
  parent_filled_at?: string | null;
  source_label?: string | null;
  content_hash: string;
};

export type ExistingReportIdentity = IncomingReportIdentity & {
  id: string;
};

export type DedupeDecision =
  | { action: "skip_duplicate"; existing_id: string }
  | { action: "insert_new" }
  | { action: "insert_and_flag_conflict"; conflicting_ids: string[] };

/**
 * Identity + timestamp alone are insufficient.
 * Exact duplicate = same content hash + source (even when ת.ז. is missing).
 * Same identity + same filled_at + different content → keep both and flag for review.
 */
export function decideReportDedupe(
  incoming: IncomingReportIdentity,
  existingForYouth: ExistingReportIdentity[],
): DedupeDecision {
  const exact = existingForYouth.find(
    (row) =>
      row.content_hash === incoming.content_hash &&
      String(row.source_label || "") === String(incoming.source_label || ""),
  );
  if (exact) {
    return { action: "skip_duplicate", existing_id: exact.id };
  }

  const incomingId = normalizeIdentityNumber(incoming.identity_number);
  const incomingTime = incoming.parent_filled_at ? String(incoming.parent_filled_at) : "";

  if (incomingId && incomingTime) {
    const sameIdAndTime = existingForYouth.filter((row) => {
      const rowId = normalizeIdentityNumber(row.identity_number);
      const rowTime = row.parent_filled_at ? String(row.parent_filled_at) : "";
      return rowId === incomingId && rowTime === incomingTime && row.content_hash !== incoming.content_hash;
    });
    if (sameIdAndTime.length > 0) {
      return {
        action: "insert_and_flag_conflict",
        conflicting_ids: sameIdAndTime.map((r) => r.id),
      };
    }
  }

  return { action: "insert_new" };
}

export async function hashReportContent(parts: {
  raw_answers: unknown;
  source_label?: string | null;
  parent_filled_at?: string | null;
  identity_number?: string | null;
}): Promise<string> {
  const payload = JSON.stringify({
    raw: parts.raw_answers ?? {},
    source: parts.source_label ?? "",
    filled: parts.parent_filled_at ?? "",
    id: normalizeIdentityNumber(parts.identity_number) ?? "",
  });

  if (typeof crypto !== "undefined" && crypto.subtle) {
    const data = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  // Node fallback for tests
  const { createHash } = await import("crypto");
  return createHash("sha256").update(payload).digest("hex");
}
