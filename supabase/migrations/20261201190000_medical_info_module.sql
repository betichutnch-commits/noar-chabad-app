-- Medical info module: durable youth identity, medical cases, grants, private storage.
-- Do NOT apply to production from agent workflows without explicit ops approval.
-- Local / isolated test DB only until review.

begin;

-- ---------------------------------------------------------------------------
-- Helpers: branch key (normalize for comparison; do not auto-merge variants)
-- ---------------------------------------------------------------------------
create or replace function public.medical_normalize_branch_key(raw text)
returns text
language sql
immutable
as $$
  select nullif(
    lower(
      trim(
        regexp_replace(
          replace(replace(coalesce(raw, ''), '״', '"'), '׳', ''''),
          '\s+',
          ' ',
          'g'
        )
      )
    ),
    ''
  );
$$;

create or replace function public.medical_normalize_department_key(raw text)
returns text
language sql
immutable
as $$
  select nullif(
    trim(
      regexp_replace(
        replace(coalesce(raw, ''), '״', '"'),
        '\s+',
        ' ',
        'g'
      )
    ),
    ''
  );
$$;

-- ---------------------------------------------------------------------------
-- Grants (explicit; never implied by trip roles / is_tech_admin content access)
-- ---------------------------------------------------------------------------
create table if not exists public.medical_user_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  capability text not null check (
    capability in (
      'manage_grants',
      'intake',
      'approve',
      'view_full_case',
      'view_staff_card'
    )
  ),
  -- Branch scope ALWAYS requires department. Branch-only rows are invalid.
  scope_type text not null check (scope_type in ('all', 'department', 'branch')),
  department text null,
  branch_raw text null,
  branch_key text null,
  granted_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint medical_user_grants_scope_shape check (
    (scope_type = 'all' and department is null and branch_raw is null and branch_key is null)
    or (scope_type = 'department' and department is not null and branch_raw is null and branch_key is null)
    or (scope_type = 'branch' and department is not null and branch_raw is not null and branch_key is not null)
  )
);

create unique index if not exists medical_user_grants_unique_idx
  on public.medical_user_grants (
    user_id,
    capability,
    scope_type,
    coalesce(department, ''),
    coalesce(branch_key, '')
  );

create index if not exists medical_user_grants_user_idx
  on public.medical_user_grants (user_id);

-- ---------------------------------------------------------------------------
-- Youth (durable participant identity — not trip-scoped)
-- ---------------------------------------------------------------------------
create table if not exists public.youth_participants (
  id uuid primary key default gen_random_uuid(),
  identity_number text null,
  first_name text not null default '',
  last_name text not null default '',
  gender text null check (gender is null or gender in ('female', 'male', 'unknown')),
  identity_match_status text not null default 'ok'
    check (identity_match_status in ('ok', 'needs_review', 'conflict')),
  identity_review_notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists youth_participants_identity_idx
  on public.youth_participants (identity_number)
  where identity_number is not null and identity_number <> '';

-- Active affiliation grants card/case scope; historical rows never grant access.
create table if not exists public.youth_affiliations (
  id uuid primary key default gen_random_uuid(),
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  department text not null,
  branch_raw text not null default '',
  branch_key text null,
  grade text null,
  period_label text null,
  period_start date null,
  period_end date null,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists youth_affiliations_youth_idx
  on public.youth_affiliations (youth_id);

create index if not exists youth_affiliations_active_scope_idx
  on public.youth_affiliations (department, branch_key)
  where is_active = true;

create unique index if not exists youth_affiliations_one_active_per_youth_idx
  on public.youth_affiliations (youth_id)
  where is_active = true;

-- ---------------------------------------------------------------------------
-- Import
-- ---------------------------------------------------------------------------
create table if not exists public.medical_column_mappings (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  mapping jsonb not null default '{}'::jsonb,
  created_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.medical_import_batches (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  department text not null,
  period_label text null,
  mapping_id uuid null references public.medical_column_mappings(id) on delete set null,
  imported_by uuid null references auth.users(id) on delete set null,
  imported_at timestamptz not null default now(),
  stats jsonb not null default '{}'::jsonb
);

-- ---------------------------------------------------------------------------
-- Parent reports (immutable source)
-- ---------------------------------------------------------------------------
create table if not exists public.medical_parent_reports (
  id uuid primary key default gen_random_uuid(),
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  batch_id uuid null references public.medical_import_batches(id) on delete set null,
  parent_filled_at timestamptz null,
  import_received_at timestamptz not null default now(),
  filler_name text null,
  filler_phone text null,
  consent_raw text null,
  consent_share_status text not null default 'unclear'
    check (consent_share_status in ('granted', 'not_granted', 'unclear', 'needs_review')),
  raw_answers jsonb not null default '{}'::jsonb,
  normalized jsonb not null default '{}'::jsonb,
  source_label text not null default 'import',
  content_hash text not null,
  duplicate_of_report_id uuid null references public.medical_parent_reports(id) on delete set null,
  identity_time_content_conflict boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists medical_parent_reports_youth_idx
  on public.medical_parent_reports (youth_id);

create unique index if not exists medical_parent_reports_dedupe_idx
  on public.medical_parent_reports (
    youth_id,
    content_hash,
    (coalesce(source_label, '')),
    (coalesce(batch_id::text, ''))
  );

-- ---------------------------------------------------------------------------
-- Structured medical content
-- ---------------------------------------------------------------------------
create table if not exists public.medical_conditions (
  id uuid primary key default gen_random_uuid(),
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  source_report_id uuid null references public.medical_parent_reports(id) on delete set null,
  condition_kind text not null check (condition_kind in ('allergy', 'other_sensitivity')),
  description_raw text not null default '',
  triggers_raw text null,
  exposure_raw text null,
  past_reactions_raw text null,
  life_threatening text not null default 'not_provided'
    check (life_threatening in ('yes', 'no', 'not_provided', 'not_applicable', 'unclear')),
  equipment_needed text not null default 'not_provided'
    check (equipment_needed in ('yes', 'no', 'not_provided', 'not_applicable', 'unclear')),
  brings_own_equipment text not null default 'not_provided'
    check (brings_own_equipment in ('yes', 'no', 'not_provided', 'not_applicable', 'unclear')),
  recognizes_symptoms text not null default 'not_provided'
    check (recognizes_symptoms in ('yes', 'no', 'not_provided', 'not_applicable', 'unclear')),
  school_aide text not null default 'not_provided'
    check (school_aide in ('yes', 'no', 'not_provided', 'not_applicable', 'unclear')),
  notes_raw text null,
  provenance text not null default 'parent_said'
    check (provenance in ('parent_said', 'from_document', 'internal_note')),
  created_at timestamptz not null default now()
);

create table if not exists public.medical_contacts (
  id uuid primary key default gen_random_uuid(),
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  source_report_id uuid null references public.medical_parent_reports(id) on delete set null,
  name text null,
  relation text null,
  phone text not null default '',
  needs_review boolean not null default false,
  provenance text not null default 'parent_said',
  created_at timestamptz not null default now()
);

create table if not exists public.medical_documents (
  id uuid primary key default gen_random_uuid(),
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  storage_bucket text not null default 'medical-files',
  storage_path text not null,
  doc_type text null,
  received_at date null,
  document_date date null,
  uploaded_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.medical_tasks (
  id uuid primary key default gen_random_uuid(),
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  title text not null,
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  assignee_id uuid null references auth.users(id) on delete set null,
  due_at timestamptz null,
  created_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz null
);

create table if not exists public.medical_call_notes (
  id uuid primary key default gen_random_uuid(),
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  task_id uuid null references public.medical_tasks(id) on delete set null,
  occurred_at timestamptz not null,
  with_whom text null,
  summary text not null default '',
  documented_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.medical_flags (
  id uuid primary key default gen_random_uuid(),
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  code text not null,
  explanation text not null,
  source_ref text null,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz null
);

create table if not exists public.medical_case_state (
  youth_id uuid primary key references public.youth_participants(id) on delete cascade,
  treatment_status text not null default 'new'
    check (treatment_status in ('new', 'in_review', 'waiting_completion', 'ready_to_approve', 'approved')),
  freshness_status text not null default 'not_verified'
    check (freshness_status in ('not_verified', 'verified_with_parent', 'needs_update')),
  freshness_verified_at date null,
  share_status text not null default 'unclear'
    check (share_status in ('granted', 'not_granted', 'needs_review', 'unclear')),
  assignee_id uuid null references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Approved version is the single source of truth for published staff content.
create table if not exists public.medical_approved_versions (
  id uuid primary key default gen_random_uuid(),
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  snapshot jsonb not null,
  based_on_draft_hash text not null,
  approved_by uuid not null references auth.users(id),
  approved_at timestamptz not null default now(),
  published boolean not null default true,
  unpublished_at timestamptz null,
  unpublished_by uuid null references auth.users(id) on delete set null,
  unpublish_reason text null
);

create index if not exists medical_approved_versions_youth_idx
  on public.medical_approved_versions (youth_id, approved_at desc);

-- Staff card is a pointer to an approved version — not an independently editable copy.
create table if not exists public.medical_staff_cards (
  youth_id uuid primary key references public.youth_participants(id) on delete cascade,
  approved_version_id uuid not null references public.medical_approved_versions(id) on delete restrict,
  published boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.medical_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid null references auth.users(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid null,
  youth_id uuid null references public.youth_participants(id) on delete set null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists medical_audit_log_youth_idx
  on public.medical_audit_log (youth_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Access helpers (active affiliation only)
-- ---------------------------------------------------------------------------
create or replace function public.medical_actor_has_capability(
  actor_id uuid,
  needed text,
  dept text default null,
  branch_key text default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  ok boolean := false;
begin
  if actor_id is null or needed is null then
    return false;
  end if;

  select exists (
    select 1
    from public.medical_user_grants g
    where g.user_id = actor_id
      and g.capability = needed
      and (
        g.scope_type = 'all'
        or (
          g.scope_type = 'department'
          and public.medical_normalize_department_key(g.department)
            = public.medical_normalize_department_key(dept)
        )
        or (
          g.scope_type = 'branch'
          and public.medical_normalize_department_key(g.department)
            = public.medical_normalize_department_key(dept)
          and g.branch_key is not null
          and branch_key is not null
          and g.branch_key = branch_key
        )
      )
  ) into ok;

  return ok;
end;
$$;

create or replace function public.medical_youth_active_scope(p_youth_id uuid)
returns table (department text, branch_key text)
language sql
stable
security definer
set search_path = public
as $$
  select a.department, a.branch_key
  from public.youth_affiliations a
  where a.youth_id = p_youth_id
    and a.is_active = true
  limit 1;
$$;

create or replace function public.medical_can_view_full_case(actor_id uuid, p_youth_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  d text;
  b text;
begin
  select s.department, s.branch_key into d, b
  from public.medical_youth_active_scope(p_youth_id) s;

  if d is null then
    -- No clear active affiliation → do not broaden access.
    return public.medical_actor_has_capability(actor_id, 'view_full_case', null, null)
      and exists (
        select 1 from public.medical_user_grants g
        where g.user_id = actor_id and g.capability = 'view_full_case' and g.scope_type = 'all'
      );
  end if;

  return public.medical_actor_has_capability(actor_id, 'view_full_case', d, b)
    or public.medical_actor_has_capability(actor_id, 'intake', d, b)
    or public.medical_actor_has_capability(actor_id, 'approve', d, b);
end;
$$;

create or replace function public.medical_can_view_staff_card(actor_id uuid, p_youth_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  d text;
  b text;
begin
  if public.medical_can_view_full_case(actor_id, p_youth_id) then
    return true;
  end if;

  select s.department, s.branch_key into d, b
  from public.medical_youth_active_scope(p_youth_id) s;

  if d is null then
    return exists (
      select 1 from public.medical_user_grants g
      where g.user_id = actor_id and g.capability = 'view_staff_card' and g.scope_type = 'all'
    );
  end if;

  return public.medical_actor_has_capability(actor_id, 'view_staff_card', d, b);
end;
$$;

create or replace function public.medical_can_manage_grants(actor_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.medical_user_grants g
    where g.user_id = actor_id and g.capability = 'manage_grants'
  );
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.medical_user_grants enable row level security;
alter table public.youth_participants enable row level security;
alter table public.youth_affiliations enable row level security;
alter table public.medical_column_mappings enable row level security;
alter table public.medical_import_batches enable row level security;
alter table public.medical_parent_reports enable row level security;
alter table public.medical_conditions enable row level security;
alter table public.medical_contacts enable row level security;
alter table public.medical_documents enable row level security;
alter table public.medical_tasks enable row level security;
alter table public.medical_call_notes enable row level security;
alter table public.medical_flags enable row level security;
alter table public.medical_case_state enable row level security;
alter table public.medical_approved_versions enable row level security;
alter table public.medical_staff_cards enable row level security;
alter table public.medical_audit_log enable row level security;

-- Grants: users see own grants; manage_grants can read all; inserts only via manage_grants
drop policy if exists medical_grants_select on public.medical_user_grants;
create policy medical_grants_select on public.medical_user_grants
for select using (
  user_id = auth.uid()
  or public.medical_can_manage_grants(auth.uid())
);

-- Grant managers may administer others only — never insert/update/delete their own rows
-- (blocks self-elevation of any capability, including manage_grants / view_full_case).
drop policy if exists medical_grants_write on public.medical_user_grants;
create policy medical_grants_write on public.medical_user_grants
for all
using (
  public.medical_can_manage_grants(auth.uid())
  and user_id <> auth.uid()
)
with check (
  public.medical_can_manage_grants(auth.uid())
  and user_id <> auth.uid()
);

-- Youth + related: full case access
drop policy if exists youth_select on public.youth_participants;
create policy youth_select on public.youth_participants
for select using (public.medical_can_view_full_case(auth.uid(), id));

drop policy if exists youth_write on public.youth_participants;
create policy youth_write on public.youth_participants
for all using (public.medical_can_view_full_case(auth.uid(), id))
with check (public.medical_can_view_full_case(auth.uid(), id));

drop policy if exists youth_aff_select on public.youth_affiliations;
create policy youth_aff_select on public.youth_affiliations
for select using (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists youth_aff_write on public.youth_affiliations;
create policy youth_aff_write on public.youth_affiliations
for all using (public.medical_can_view_full_case(auth.uid(), youth_id))
with check (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_reports_select on public.medical_parent_reports;
create policy medical_reports_select on public.medical_parent_reports
for select using (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_reports_insert on public.medical_parent_reports;
create policy medical_reports_insert on public.medical_parent_reports
for insert with check (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_conditions_all on public.medical_conditions;
create policy medical_conditions_all on public.medical_conditions
for all using (public.medical_can_view_full_case(auth.uid(), youth_id))
with check (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_contacts_all on public.medical_contacts;
create policy medical_contacts_all on public.medical_contacts
for all using (public.medical_can_view_full_case(auth.uid(), youth_id))
with check (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_documents_all on public.medical_documents;
create policy medical_documents_all on public.medical_documents
for all using (public.medical_can_view_full_case(auth.uid(), youth_id))
with check (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_tasks_all on public.medical_tasks;
create policy medical_tasks_all on public.medical_tasks
for all using (public.medical_can_view_full_case(auth.uid(), youth_id))
with check (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_calls_all on public.medical_call_notes;
create policy medical_calls_all on public.medical_call_notes
for all using (public.medical_can_view_full_case(auth.uid(), youth_id))
with check (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_flags_all on public.medical_flags;
create policy medical_flags_all on public.medical_flags
for all using (public.medical_can_view_full_case(auth.uid(), youth_id))
with check (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_case_state_all on public.medical_case_state;
create policy medical_case_state_all on public.medical_case_state
for all using (public.medical_can_view_full_case(auth.uid(), youth_id))
with check (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_versions_select on public.medical_approved_versions;
create policy medical_versions_select on public.medical_approved_versions
for select using (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_versions_write on public.medical_approved_versions;
create policy medical_versions_write on public.medical_approved_versions
for all using (public.medical_can_view_full_case(auth.uid(), youth_id))
with check (public.medical_can_view_full_case(auth.uid(), youth_id));

-- Staff cards: visible to card viewers (published only) or full-case users
drop policy if exists medical_staff_cards_select on public.medical_staff_cards;
create policy medical_staff_cards_select on public.medical_staff_cards
for select using (
  (
    published = true
    and public.medical_can_view_staff_card(auth.uid(), youth_id)
  )
  or public.medical_can_view_full_case(auth.uid(), youth_id)
);

drop policy if exists medical_staff_cards_write on public.medical_staff_cards;
create policy medical_staff_cards_write on public.medical_staff_cards
for all using (public.medical_can_view_full_case(auth.uid(), youth_id))
with check (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_batches_all on public.medical_import_batches;
create policy medical_batches_all on public.medical_import_batches
for all using (
  exists (
    select 1 from public.medical_user_grants g
    where g.user_id = auth.uid()
      and g.capability in ('intake', 'approve', 'view_full_case', 'manage_grants')
  )
)
with check (
  exists (
    select 1 from public.medical_user_grants g
    where g.user_id = auth.uid() and g.capability in ('intake', 'approve')
  )
);

drop policy if exists medical_mappings_all on public.medical_column_mappings;
create policy medical_mappings_all on public.medical_column_mappings
for all using (
  exists (
    select 1 from public.medical_user_grants g
    where g.user_id = auth.uid()
      and g.capability in ('intake', 'approve', 'view_full_case', 'manage_grants')
  )
)
with check (
  exists (
    select 1 from public.medical_user_grants g
    where g.user_id = auth.uid() and g.capability in ('intake', 'approve')
  )
);

-- Audit: insert own rows; select if full-case on youth or manage_grants
drop policy if exists medical_audit_insert on public.medical_audit_log;
create policy medical_audit_insert on public.medical_audit_log
for insert with check (actor_id = auth.uid());

drop policy if exists medical_audit_select on public.medical_audit_log;
create policy medical_audit_select on public.medical_audit_log
for select using (
  public.medical_can_manage_grants(auth.uid())
  or (youth_id is not null and public.medical_can_view_full_case(auth.uid(), youth_id))
);

-- ---------------------------------------------------------------------------
-- Dedicated private storage bucket (separate from trip-files)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('medical-files', 'medical-files', false, 20971520)
on conflict (id) do update set public = false;

drop policy if exists medical_files_select on storage.objects;
create policy medical_files_select on storage.objects
for select using (
  bucket_id = 'medical-files'
  and exists (
    select 1
    from public.medical_documents d
    where d.storage_bucket = 'medical-files'
      and d.storage_path = name
      and public.medical_can_view_full_case(auth.uid(), d.youth_id)
  )
);

drop policy if exists medical_files_insert on storage.objects;
create policy medical_files_insert on storage.objects
for insert with check (
  bucket_id = 'medical-files'
  and exists (
    select 1 from public.medical_user_grants g
    where g.user_id = auth.uid() and g.capability in ('intake', 'approve')
  )
);

drop policy if exists medical_files_update on storage.objects;
create policy medical_files_update on storage.objects
for update using (
  bucket_id = 'medical-files'
  and exists (
    select 1 from public.medical_user_grants g
    where g.user_id = auth.uid() and g.capability in ('intake', 'approve')
  )
);

drop policy if exists medical_files_delete on storage.objects;
create policy medical_files_delete on storage.objects
for delete using (
  bucket_id = 'medical-files'
  and exists (
    select 1 from public.medical_user_grants g
    where g.user_id = auth.uid() and g.capability in ('intake', 'approve')
  )
);

commit;
