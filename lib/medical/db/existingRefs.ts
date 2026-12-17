import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExistingReportRef, ExistingYouthRef } from "@/lib/medical/import/preview";

export async function listDbYouthRefs(supabase: SupabaseClient): Promise<ExistingYouthRef[]> {
  const { data, error } = await supabase
    .from("youth_participants")
    .select("id, identity_number, first_name, last_name");
  if (error || !data) return [];
  return data.map((y) => ({
    id: y.id,
    identity_number: y.identity_number,
    first_name: y.first_name || "",
    last_name: y.last_name || "",
  }));
}

export async function listDbReportRefs(supabase: SupabaseClient): Promise<ExistingReportRef[]> {
  const { data: reports, error } = await supabase
    .from("medical_parent_reports")
    .select("id, youth_id, parent_filled_at, source_label, content_hash");
  if (error || !reports?.length) return [];

  const youthIds = Array.from(new Set(reports.map((r) => r.youth_id)));
  const { data: youths } = await supabase
    .from("youth_participants")
    .select("id, identity_number")
    .in("id", youthIds);
  const idMap = new Map((youths || []).map((y) => [y.id, y.identity_number as string | null]));

  return reports.map((r) => ({
    id: r.id,
    youth_id: r.youth_id,
    identity_number: idMap.get(r.youth_id) ?? null,
    parent_filled_at: r.parent_filled_at,
    source_label: r.source_label,
    content_hash: r.content_hash,
  }));
}
