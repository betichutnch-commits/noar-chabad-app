-- Safe rollback for the medical info module ONLY.
-- Does NOT touch trips, profiles, notifications, contact_messages, or any other org tables.
-- Only drops medical_* / youth_* tables, medical_* functions, and medical-files storage policies.

begin;

-- Storage policies (medical-files bucket only)
drop policy if exists medical_files_select on storage.objects;
drop policy if exists medical_files_insert on storage.objects;
drop policy if exists medical_files_update on storage.objects;
drop policy if exists medical_files_delete on storage.objects;

-- RPC & helper functions (medical_* only)
drop function if exists public.medical_test_count_internal_tx_flags();
drop function if exists public.medical_test_is_youth_row_locked(uuid);
drop function if exists public.medical_test_hold_lock_and_mutate(uuid, text, text, integer);
drop function if exists public.medical_test_concurrent_flag_mutation(uuid, text, text, integer);
drop function if exists public.medical_approve_and_publish(uuid, bigint, text, integer);
drop function if exists public.medical_approve_and_publish(uuid, bigint, text);
drop function if exists public.medical_approve_and_publish(uuid, jsonb, text, text);
drop function if exists public.medical_get_approval_preview(uuid);
drop function if exists public.medical_compute_card_draft_internal(uuid);
drop function if exists public.medical_unpublish_staff_card(uuid, text);
drop function if exists public.medical_list_published_staff_cards(text);
drop function if exists public.medical_can_approve_case(uuid, uuid);
drop function if exists public.medical_insert_parent_report(
  uuid, uuid, timestamptz, text, text, text, text, jsonb, jsonb, text, text, boolean
);
drop function if exists public.medical_actor_has_intake(uuid);
drop function if exists public.medical_can_manage_grants(uuid);
drop function if exists public.medical_can_view_staff_card(uuid, uuid);
drop function if exists public.medical_can_view_full_case(uuid, uuid);
drop function if exists public.medical_youth_active_scope(uuid);
drop function if exists public.medical_actor_has_capability(uuid, text, text, text);
drop function if exists public.medical_normalize_department_key(text);
drop function if exists public.medical_normalize_branch_key(text);

-- Tables (reverse dependency order; medical_* and youth_* only)
drop table if exists public.medical_audit_log;
drop table if exists public.medical_staff_cards;
drop table if exists public.medical_approved_versions;
drop table if exists public.medical_case_state;
drop table if exists public.medical_flags;
drop table if exists public.medical_call_notes;
drop table if exists public.medical_tasks;
drop table if exists public.medical_documents;
drop table if exists public.medical_contacts;
drop table if exists public.medical_conditions;
drop table if exists public.medical_parent_reports;
drop table if exists public.medical_import_batches;
drop table if exists public.medical_column_mappings;
drop table if exists public.youth_affiliations;
drop table if exists public.youth_participants;
drop table if exists public.medical_user_grants;
drop table if exists public.medical_internal_tx_flags;

drop function if exists public.medical_trg_child_bump_draft_rev();
drop function if exists public.medical_trg_youth_participants_draft_rev();
drop function if exists public.medical_bump_youth_draft_revision(uuid);

-- Note: storage bucket 'medical-files' is intentionally left empty/private
-- (Supabase blocks DELETE from storage.buckets if objects exist; remove via Dashboard if needed).

commit;
