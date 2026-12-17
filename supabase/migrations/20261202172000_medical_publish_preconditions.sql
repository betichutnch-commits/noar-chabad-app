-- Enforce publishing preconditions & documented verification provenance at the PostgreSQL level.
--
-- Every verification (share consent, freshness, emergency contact) MUST record:
--   - WHO verified (`*_verified_by` / `verified_by`)
--   - WHEN (`*_verified_at` / `verified_at`)
--   - ON WHAT BASIS (`*_verification_basis` text and/or `*_verification_call_id` FK to medical_call_notes)
--
-- Resolving any flag in `medical_flags` MUST record:
--   - `resolved_by`, `resolved_at`, and non-empty `resolution_note` (enforced via CHECK constraint + RPC).
--
-- Preconditions enforced inside `medical_approve_and_publish` under `FOR UPDATE` lock:
-- 1. Explicit share consent: `share_status = 'granted'` + who/when/basis documented.
-- 2. Freshness verification: `freshness_status = 'verified_with_parent'` + who/when/basis documented.
-- 3. At least one emergency contact with name, relation, valid phone (9-15 digits),
--    `needs_review = false`, `verified_with_parent = true` + who/when/basis documented.
-- 4. Zero open blocking flags (`status = 'open'` and `code <> 'call_requested'`),
--    and zero resolved blocking flags missing `resolved_by` / `resolved_at` / `resolution_note`.
--
-- Draft work remains allowed while incomplete; only publishing is blocked.
-- Does NOT modify any existing published cards or unrelated tables (`trips`, `profiles`).

begin;

-- 1. Documented verification provenance on `medical_case_state` (freshness + share consent)
alter table public.medical_case_state
  add column if not exists freshness_verified_by uuid null references auth.users(id) on delete set null,
  add column if not exists freshness_verification_basis text null,
  add column if not exists freshness_verification_call_id uuid null references public.medical_call_notes(id) on delete set null,
  add column if not exists share_verified_at timestamptz null,
  add column if not exists share_verified_by uuid null references auth.users(id) on delete set null,
  add column if not exists share_verification_basis text null,
  add column if not exists share_verification_call_id uuid null references public.medical_call_notes(id) on delete set null;

-- 2. Documented parent verification on `medical_contacts` (never mutates parent report source)
alter table public.medical_contacts
  add column if not exists verified_with_parent boolean not null default false,
  add column if not exists verified_at timestamptz null,
  add column if not exists verified_by uuid null references auth.users(id) on delete set null,
  add column if not exists verification_basis text null,
  add column if not exists verification_call_id uuid null references public.medical_call_notes(id) on delete set null;

-- 3. Documented resolution on `medical_flags` (closing a gap requires documented solution)
alter table public.medical_flags
  add column if not exists resolved_by uuid null references auth.users(id) on delete set null,
  add column if not exists resolution_note text null,
  add column if not exists resolution_call_id uuid null references public.medical_call_notes(id) on delete set null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'medical_flags_resolved_requires_doc'
      and conrelid = 'public.medical_flags'::regclass
  ) then
    alter table public.medical_flags
      add constraint medical_flags_resolved_requires_doc
      check (
        status <> 'resolved'
        or (
          resolved_at is not null
          and resolved_by is not null
          and btrim(coalesce(resolution_note, '')) <> ''
        )
      ) not valid;
  end if;
end $$;

-- 4. Update internal draft computation to enforce documented provenance (not just status flags)
drop function if exists public.medical_get_approval_preview(uuid);
drop function if exists public.medical_compute_card_draft_internal(uuid);

create or replace function public.medical_compute_card_draft_internal(p_youth_id uuid)
returns table (
  draft_revision bigint,
  draft_hash text,
  snapshot jsonb,
  sources jsonb,
  freshness_status text,
  share_status text,
  open_flags jsonb,
  publish_blockers jsonb
)
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_youth record;
  v_aff record;
  v_state record;
  v_freshness text;
  v_freshness_verified_at date;
  v_freshness_documented boolean := false;
  v_share text;
  v_share_documented boolean := false;
  v_conditions jsonb;
  v_contacts jsonb;
  v_verified_contact_count integer;
  v_blocking_flags jsonb;
  v_undocumented_resolved_count integer := 0;
  v_blockers jsonb := '[]'::jsonb;
  v_snapshot jsonb;
  v_sources jsonb;
  v_open_flags jsonb;
  v_hash_payload jsonb;
  v_hash text;
begin
  select yp.id, yp.first_name, yp.last_name, yp.identity_match_status, yp.draft_revision
  into v_youth
  from public.youth_participants yp
  where yp.id = p_youth_id;

  if not found then
    return;
  end if;

  select ya.department, ya.branch_raw, ya.grade
  into v_aff
  from public.youth_affiliations ya
  where ya.youth_id = p_youth_id
  order by ya.is_active desc, ya.created_at desc
  limit 1;

  select
    s.freshness_status,
    s.freshness_verified_at,
    s.freshness_verified_by,
    s.freshness_verification_basis,
    s.freshness_verification_call_id,
    s.share_status,
    s.share_verified_at,
    s.share_verified_by,
    s.share_verification_basis,
    s.share_verification_call_id
  into v_state
  from public.medical_case_state s
  where s.youth_id = p_youth_id;

  v_freshness := coalesce(v_state.freshness_status, 'not_verified');
  v_freshness_verified_at := v_state.freshness_verified_at;
  v_freshness_documented := (
    v_freshness = 'verified_with_parent'
    and v_state.freshness_verified_at is not null
    and v_state.freshness_verified_by is not null
    and (
      btrim(coalesce(v_state.freshness_verification_basis, '')) <> ''
      or v_state.freshness_verification_call_id is not null
    )
  );

  v_share := coalesce(v_state.share_status, 'unclear');
  v_share_documented := (
    v_share = 'granted'
    and v_state.share_verified_at is not null
    and v_state.share_verified_by is not null
    and (
      btrim(coalesce(v_state.share_verification_basis, '')) <> ''
      or v_state.share_verification_call_id is not null
    )
  );

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'condition_kind', c.condition_kind,
        'description_raw', c.description_raw,
        'triggers_raw', c.triggers_raw,
        'life_threatening', c.life_threatening,
        'equipment_needed', c.equipment_needed,
        'brings_own_equipment', c.brings_own_equipment
      )
      order by c.created_at asc, c.id asc
    ),
    '[]'::jsonb
  )
  into v_conditions
  from public.medical_conditions c
  where c.youth_id = p_youth_id
    and c.provenance <> 'internal_note';

  -- Only parent-verified contacts with name, relation, valid phone, AND documented who/when/basis
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'name', btrim(ct.name),
          'relation', btrim(ct.relation),
          'phone', btrim(ct.phone)
        )
        order by ct.created_at asc, ct.id asc
      ),
      '[]'::jsonb
    ),
    count(*)::integer
  into v_contacts, v_verified_contact_count
  from public.medical_contacts ct
  where ct.youth_id = p_youth_id
    and ct.needs_review = false
    and ct.verified_with_parent = true
    and ct.verified_at is not null
    and ct.verified_by is not null
    and (
      btrim(coalesce(ct.verification_basis, '')) <> ''
      or ct.verification_call_id is not null
    )
    and btrim(coalesce(ct.name, '')) <> ''
    and btrim(coalesce(ct.relation, '')) <> ''
    and length(regexp_replace(coalesce(ct.phone, ''), '\D', '', 'g')) between 9 and 15;

  v_snapshot := jsonb_build_object(
    'first_name', coalesce(v_youth.first_name, ''),
    'last_name', coalesce(v_youth.last_name, ''),
    'department', v_aff.department,
    'branch_raw', v_aff.branch_raw,
    'grade', v_aff.grade,
    'freshness_status', v_freshness,
    'share_status', v_share,
    'conditions', v_conditions,
    'emergency_contacts', v_contacts
  );

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'source_label', r.source_label,
        'parent_filled_at', r.parent_filled_at,
        'filler_name', r.filler_name
      )
      order by r.created_at asc, r.id asc
    ),
    '[]'::jsonb
  )
  into v_sources
  from public.medical_parent_reports r
  where r.youth_id = p_youth_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', f.id,
        'code', f.code,
        'explanation', f.explanation
      )
      order by f.code asc, f.explanation asc, f.id asc
    ),
    '[]'::jsonb
  )
  into v_open_flags
  from public.medical_flags f
  where f.youth_id = p_youth_id
    and f.status = 'open';

  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', f.id, 'code', f.code, 'explanation', f.explanation)
      order by f.code asc, f.explanation asc, f.id asc
    ),
    '[]'::jsonb
  )
  into v_blocking_flags
  from public.medical_flags f
  where f.youth_id = p_youth_id
    and f.status = 'open'
    and f.code <> 'call_requested';

  select count(*)::integer
  into v_undocumented_resolved_count
  from public.medical_flags f
  where f.youth_id = p_youth_id
    and f.status = 'resolved'
    and f.code <> 'call_requested'
    and (
      f.resolved_at is null
      or f.resolved_by is null
      or btrim(coalesce(f.resolution_note, '')) = ''
    );

  -- Compute publish blockers
  if not v_share_documented then
    v_blockers := v_blockers || jsonb_build_array(
      jsonb_build_object(
        'code', 'share_status_not_granted',
        'message', 'נדרש אישור שיתוף מפורש לצוות המתועד עם מאמת, מועד ושיחה/אסמכתה'
      )
    );
  end if;

  if not v_freshness_documented then
    v_blockers := v_blockers || jsonb_build_array(
      jsonb_build_object(
        'code', 'freshness_not_verified',
        'message', 'נדרש אימות עדכניות מתועד מול ההורה (כולל מי אימת, מתי ועל סמך איזו שיחה או אסמכתה)'
      )
    );
  end if;

  if coalesce(v_verified_contact_count, 0) < 1 then
    v_blockers := v_blockers || jsonb_build_array(
      jsonb_build_object(
        'code', 'no_verified_contact',
        'message', 'נדרש לפחות איש קשר אחד מאומת מול ההורה (שם, קרבה, טלפון תקין, מי אימת, מתי ואסמכתה)'
      )
    );
  end if;

  if jsonb_array_length(v_blocking_flags) > 0 or coalesce(v_undocumented_resolved_count, 0) > 0 then
    v_blockers := v_blockers || jsonb_build_array(
      jsonb_build_object(
        'code', 'blocking_open_flags',
        'message', 'קיימים חוסרים חוסמים פתוחים או חוסרים שנסגרו ללא תיעוד פתרון',
        'flags', v_blocking_flags
      )
    );
  end if;

  v_hash_payload := jsonb_build_object(
    'snapshot', v_snapshot,
    'freshness_verified_at', v_freshness_verified_at,
    'freshness_documented', v_freshness_documented,
    'share_documented', v_share_documented,
    'identity_match_status', v_youth.identity_match_status,
    'open_flags', v_open_flags,
    'report_ids', (
      select coalesce(jsonb_agg(r.id order by r.id asc), '[]'::jsonb)
      from public.medical_parent_reports r
      where r.youth_id = p_youth_id
    )
  );

  v_hash := encode(digest(convert_to(v_hash_payload::text, 'UTF8'), 'sha256'), 'hex');

  return query select
    v_youth.draft_revision,
    v_hash,
    v_snapshot,
    v_sources,
    v_freshness,
    v_share,
    v_open_flags,
    v_blockers;
end;
$$;

revoke all on function public.medical_compute_card_draft_internal(uuid) from public, anon, authenticated, service_role;

-- 5. Preview RPC returns `publish_blockers`
create or replace function public.medical_get_approval_preview(p_youth_id uuid)
returns table (
  draft_revision bigint,
  draft_hash text,
  snapshot jsonb,
  sources jsonb,
  freshness_status text,
  share_status text,
  open_flags jsonb,
  publish_blockers jsonb
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.medical_can_approve_case(auth.uid(), p_youth_id) then
    raise exception 'forbidden';
  end if;

  return query
  select
    c.draft_revision,
    c.draft_hash,
    c.snapshot,
    c.sources,
    c.freshness_status,
    c.share_status,
    c.open_flags,
    c.publish_blockers
  from public.medical_compute_card_draft_internal(p_youth_id) c;
end;
$$;

revoke all on function public.medical_get_approval_preview(uuid) from public, anon;
grant execute on function public.medical_get_approval_preview(uuid) to authenticated;

-- 6. Enforce all preconditions inside `medical_approve_and_publish` under `FOR UPDATE` lock
create or replace function public.medical_approve_and_publish(
  p_youth_id uuid,
  p_expected_draft_revision bigint,
  p_expected_draft_hash text
)
returns table (
  version_id uuid,
  approved_at timestamptz,
  draft_revision bigint,
  draft_hash text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_locked_rev bigint;
  v_calc record;
  v_version_id uuid;
  v_approved_at timestamptz;
begin
  if v_actor is null then
    raise exception 'forbidden';
  end if;

  select y.draft_revision
  into v_locked_rev
  from public.youth_participants y
  where y.id = p_youth_id
  for update;

  if not found then
    raise exception 'not_found';
  end if;

  if not public.medical_can_approve_case(v_actor, p_youth_id) then
    raise exception 'forbidden';
  end if;

  if p_expected_draft_revision is null
     or p_expected_draft_hash is null
     or btrim(p_expected_draft_hash) = '' then
    raise exception 'stale_draft';
  end if;

  if v_locked_rev <> p_expected_draft_revision then
    raise exception 'stale_draft';
  end if;

  select
    c.draft_revision,
    c.draft_hash,
    c.snapshot,
    c.publish_blockers
  into v_calc
  from public.medical_compute_card_draft_internal(p_youth_id) c;

  if v_calc.draft_hash is distinct from p_expected_draft_hash then
    raise exception 'stale_draft';
  end if;

  -- Enforce publish preconditions in DB (blocks direct RPC calls as well as UI/API)
  if jsonb_array_length(coalesce(v_calc.publish_blockers, '[]'::jsonb)) > 0 then
    raise exception 'publish_blocked:%', v_calc.publish_blockers::text;
  end if;

  insert into public.medical_internal_tx_flags (backend_pid, xact_id, flag)
  values (pg_backend_pid(), pg_current_xact_id(), 'in_approve_publish')
  on conflict do nothing;

  begin
    insert into public.medical_approved_versions (
      youth_id, snapshot, based_on_draft_hash, based_on_draft_revision, approved_by, published
    ) values (
      p_youth_id, v_calc.snapshot, v_calc.draft_hash, v_locked_rev, v_actor, true
    )
    returning id, medical_approved_versions.approved_at
    into v_version_id, v_approved_at;

    insert into public.medical_staff_cards (
      youth_id, approved_version_id, published, updated_at
    ) values (
      p_youth_id, v_version_id, true, now()
    )
    on conflict (youth_id) do update set
      approved_version_id = excluded.approved_version_id,
      published = true,
      updated_at = now();

    insert into public.medical_case_state (youth_id, treatment_status, updated_at)
    values (p_youth_id, 'approved', now())
    on conflict (youth_id) do update set
      treatment_status = 'approved',
      updated_at = now();
  exception when others then
    delete from public.medical_internal_tx_flags
    where backend_pid = pg_backend_pid()
      and xact_id = pg_current_xact_id()
      and flag = 'in_approve_publish';
    raise;
  end;

  delete from public.medical_internal_tx_flags
  where backend_pid = pg_backend_pid()
    and xact_id = pg_current_xact_id()
    and flag = 'in_approve_publish';

  insert into public.medical_audit_log (actor_id, action, target_type, target_id, youth_id, meta)
  values
    (v_actor, 'approve_version', 'medical_approved_versions', v_version_id, p_youth_id,
     jsonb_build_object(
       'based_on_draft_hash', v_calc.draft_hash,
       'based_on_draft_revision', v_locked_rev
     )),
    (v_actor, 'publish_staff_card', 'medical_staff_cards', v_version_id, p_youth_id,
     jsonb_build_object('approved_version_id', v_version_id));

  return query select v_version_id, v_approved_at, v_locked_rev, v_calc.draft_hash;
end;
$$;

revoke all on function public.medical_approve_and_publish(uuid, bigint, text) from public, anon;
grant execute on function public.medical_approve_and_publish(uuid, bigint, text) to authenticated;

commit;
