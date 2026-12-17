-- Medical import persistence hardening for isolated/test DBs.
-- DO NOT apply to organization production without explicit approval.

begin;

-- ---------------------------------------------------------------------------
-- Stable conflict key for exact report dedupe (concurrency-safe).
-- Does NOT mean two people with same answers are the same youth — matching
-- youth identity remains ת.ז.-based in application logic.
-- ---------------------------------------------------------------------------
alter table public.medical_parent_reports
  add column if not exists content_source_key text
  generated always as (content_hash || '|' || coalesce(source_label, '')) stored;

drop index if exists public.medical_parent_reports_dedupe_idx;
drop index if exists public.medical_parent_reports_content_source_uidx;
drop index if exists public.medical_parent_reports_youth_content_uidx;
drop index if exists public.medical_parent_reports_content_source_key_uidx;

create unique index medical_parent_reports_content_source_key_uidx
  on public.medical_parent_reports (content_source_key);

create unique index if not exists youth_participants_identity_unique_uidx
  on public.youth_participants (identity_number)
  where identity_number is not null and btrim(identity_number) <> '';

create unique index if not exists medical_flags_open_unique_uidx
  on public.medical_flags (youth_id, code, explanation)
  where status = 'open';

-- ---------------------------------------------------------------------------
-- Intake bootstrap permissions (create youth before affiliation exists)
-- ---------------------------------------------------------------------------
create or replace function public.medical_actor_has_intake(actor_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.medical_user_grants g
    where g.user_id = actor_id and g.capability = 'intake'
  );
$$;

revoke all on function public.medical_actor_has_intake(uuid) from public;
grant execute on function public.medical_actor_has_intake(uuid) to authenticated;

drop policy if exists youth_write on public.youth_participants;
drop policy if exists youth_select on public.youth_participants;
drop policy if exists youth_insert on public.youth_participants;
drop policy if exists youth_update on public.youth_participants;

create policy youth_select on public.youth_participants
for select using (
  public.medical_can_view_full_case(auth.uid(), id)
  or public.medical_actor_has_intake(auth.uid())
);

create policy youth_insert on public.youth_participants
for insert with check (public.medical_actor_has_intake(auth.uid()));

create policy youth_update on public.youth_participants
for update using (
  public.medical_can_view_full_case(auth.uid(), id)
  or public.medical_actor_has_intake(auth.uid())
)
with check (
  public.medical_can_view_full_case(auth.uid(), id)
  or public.medical_actor_has_intake(auth.uid())
);

drop policy if exists youth_aff_write on public.youth_affiliations;
drop policy if exists youth_aff_select on public.youth_affiliations;
drop policy if exists youth_aff_insert on public.youth_affiliations;
drop policy if exists youth_aff_update on public.youth_affiliations;

create policy youth_aff_select on public.youth_affiliations
for select using (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
);

create policy youth_aff_insert on public.youth_affiliations
for insert with check (public.medical_actor_has_intake(auth.uid()));

create policy youth_aff_update on public.youth_affiliations
for update using (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
)
with check (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
);

drop policy if exists medical_reports_insert on public.medical_parent_reports;
create policy medical_reports_insert on public.medical_parent_reports
for insert with check (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
);

drop policy if exists medical_flags_all on public.medical_flags;
drop policy if exists medical_flags_select on public.medical_flags;
drop policy if exists medical_flags_write on public.medical_flags;
create policy medical_flags_select on public.medical_flags
for select using (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
);
create policy medical_flags_write on public.medical_flags
for all using (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
)
with check (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
);

drop policy if exists medical_conditions_all on public.medical_conditions;
create policy medical_conditions_all on public.medical_conditions
for all using (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
)
with check (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
);

drop policy if exists medical_contacts_all on public.medical_contacts;
create policy medical_contacts_all on public.medical_contacts
for all using (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
)
with check (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
);

drop policy if exists medical_tasks_all on public.medical_tasks;
create policy medical_tasks_all on public.medical_tasks
for all using (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
)
with check (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
);

drop policy if exists medical_calls_all on public.medical_call_notes;
create policy medical_calls_all on public.medical_call_notes
for all using (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
)
with check (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
);

drop policy if exists medical_case_state_all on public.medical_case_state;
create policy medical_case_state_all on public.medical_case_state
for all using (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
)
with check (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or public.medical_actor_has_intake(auth.uid())
);

drop policy if exists medical_batches_all on public.medical_import_batches;
create policy medical_batches_all on public.medical_import_batches
for all using (public.medical_actor_has_intake(auth.uid()))
with check (public.medical_actor_has_intake(auth.uid()));

-- Insert report or no-op on exact content/source conflict (parallel-safe).
create or replace function public.medical_insert_parent_report(
  p_youth_id uuid,
  p_batch_id uuid,
  p_parent_filled_at timestamptz,
  p_filler_name text,
  p_filler_phone text,
  p_consent_raw text,
  p_consent_share_status text,
  p_raw_answers jsonb,
  p_normalized jsonb,
  p_source_label text,
  p_content_hash text,
  p_identity_time_content_conflict boolean default false
)
returns table (report_id uuid, inserted boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_source text := coalesce(nullif(p_source_label, ''), 'import');
begin
  if auth.uid() is null or not public.medical_actor_has_intake(auth.uid()) then
    raise exception 'forbidden';
  end if;

  insert into public.medical_parent_reports (
    youth_id, batch_id, parent_filled_at, filler_name, filler_phone, consent_raw,
    consent_share_status, raw_answers, normalized, source_label, content_hash,
    identity_time_content_conflict
  ) values (
    p_youth_id, p_batch_id, p_parent_filled_at, p_filler_name, p_filler_phone, p_consent_raw,
    coalesce(nullif(p_consent_share_status, ''), 'unclear'),
    coalesce(p_raw_answers, '{}'::jsonb),
    coalesce(p_normalized, '{}'::jsonb),
    v_source,
    p_content_hash,
    coalesce(p_identity_time_content_conflict, false)
  )
  on conflict (content_source_key) do nothing
  returning id into v_id;

  if v_id is null then
    select r.id into v_id
    from public.medical_parent_reports r
    where r.content_source_key = (p_content_hash || '|' || v_source)
    limit 1;
    return query select v_id, false;
  end if;

  return query select v_id, true;
end;
$$;

revoke all on function public.medical_insert_parent_report(
  uuid, uuid, timestamptz, text, text, text, text, jsonb, jsonb, text, text, boolean
) from public;
grant execute on function public.medical_insert_parent_report(
  uuid, uuid, timestamptz, text, text, text, text, jsonb, jsonb, text, text, boolean
) to authenticated;

commit;
