-- Close the concurrent-mutation (TOCTOU) window during staff-card approval.
--
-- Mechanism:
-- 1. `youth_participants.draft_revision bigint not null default 1` — monotonic per-youth revision.
-- 2. Triggers on youth_participants (card/identity fields) AND every related table that affects
--    the staff card or approval preconditions (youth_affiliations, medical_parent_reports,
--    medical_conditions, medical_contacts, medical_flags, medical_case_state — excluding an
--    internal `treatment_status = 'approved'` flip issued inside `medical_approve_and_publish`).
--    Each trigger updates `youth_participants.draft_revision = draft_revision + 1`, which BOTH
--    acquires a row-level write lock on `youth_participants` AND advances `draft_revision` even
--    for direct authorized DB writes bypassing the HTTP API.
-- 3. Snapshot + draft_hash are computed INSIDE PostgreSQL from authoritative tables — never
--    trusted from the client.
-- 4. `medical_approve_and_publish(p_youth_id, p_expected_draft_revision, p_expected_draft_hash)`
--    takes `SELECT ... FROM youth_participants WHERE id = p_youth_id FOR UPDATE`, serializing
--    against any concurrent child-table trigger, recomputes snapshot + draft_hash under that lock,
--    and rejects with `stale_draft` if either revision or hash differs from what the approver saw.
--
-- Additive/surgical: touches ONLY youth_participants / medical_* objects. Zero changes to trips/profiles.

begin;

create extension if not exists pgcrypto;

-- 1. Monotonic draft revision on youth_participants & recorded revision on approved versions
alter table public.youth_participants
  add column if not exists draft_revision bigint not null default 1;

alter table public.medical_approved_versions
  add column if not exists based_on_draft_revision bigint null;

-- 2. Helper triggers to bump draft_revision (serializing on youth_participants row lock)
create or replace function public.medical_bump_youth_draft_revision(p_youth_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_youth_id is null then
    return;
  end if;
  -- Skip internal status='approved' update performed inside medical_approve_and_publish
  if current_setting('medical.in_approve_publish', true) = '1' then
    return;
  end if;

  update public.youth_participants
  set draft_revision = draft_revision + 1,
      updated_at = now()
  where id = p_youth_id;
end;
$$;

revoke all on function public.medical_bump_youth_draft_revision(uuid) from public;

create or replace function public.medical_trg_youth_participants_draft_rev()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_setting('medical.in_approve_publish', true) = '1' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.first_name is distinct from old.first_name
       or new.last_name is distinct from old.last_name
       or new.identity_number is distinct from old.identity_number
       or new.gender is distinct from old.gender
       or new.identity_match_status is distinct from old.identity_match_status then
      new.draft_revision := old.draft_revision + 1;
      new.updated_at := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_youth_participants_draft_rev on public.youth_participants;
create trigger trg_youth_participants_draft_rev
before update on public.youth_participants
for each row execute function public.medical_trg_youth_participants_draft_rev();

create or replace function public.medical_trg_child_bump_draft_rev()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_id uuid;
  v_new_id uuid;
begin
  if tg_op = 'DELETE' then
    perform public.medical_bump_youth_draft_revision(old.youth_id);
    return old;
  elsif tg_op = 'INSERT' then
    perform public.medical_bump_youth_draft_revision(new.youth_id);
    return new;
  else
    v_old_id := old.youth_id;
    v_new_id := new.youth_id;
    if v_old_id is distinct from v_new_id then
      perform public.medical_bump_youth_draft_revision(v_old_id);
    end if;
    perform public.medical_bump_youth_draft_revision(v_new_id);
    return new;
  end if;
end;
$$;

-- Attach to all child tables affecting the card or approval preconditions
drop trigger if exists trg_youth_affiliations_draft_rev on public.youth_affiliations;
create trigger trg_youth_affiliations_draft_rev
after insert or update or delete on public.youth_affiliations
for each row execute function public.medical_trg_child_bump_draft_rev();

drop trigger if exists trg_medical_reports_draft_rev on public.medical_parent_reports;
create trigger trg_medical_reports_draft_rev
after insert or update or delete on public.medical_parent_reports
for each row execute function public.medical_trg_child_bump_draft_rev();

drop trigger if exists trg_medical_conditions_draft_rev on public.medical_conditions;
create trigger trg_medical_conditions_draft_rev
after insert or update or delete on public.medical_conditions
for each row execute function public.medical_trg_child_bump_draft_rev();

drop trigger if exists trg_medical_contacts_draft_rev on public.medical_contacts;
create trigger trg_medical_contacts_draft_rev
after insert or update or delete on public.medical_contacts
for each row execute function public.medical_trg_child_bump_draft_rev();

drop trigger if exists trg_medical_flags_draft_rev on public.medical_flags;
create trigger trg_medical_flags_draft_rev
after insert or update or delete on public.medical_flags
for each row execute function public.medical_trg_child_bump_draft_rev();

drop trigger if exists trg_medical_case_state_draft_rev on public.medical_case_state;
create trigger trg_medical_case_state_draft_rev
after insert or update or delete on public.medical_case_state
for each row execute function public.medical_trg_child_bump_draft_rev();

-- 3. Authoritative in-DB snapshot + draft_hash builder (internal helper)
create or replace function public.medical_compute_card_draft_internal(p_youth_id uuid)
returns table (
  draft_revision bigint,
  draft_hash text,
  snapshot jsonb,
  sources jsonb,
  freshness_status text,
  share_status text,
  open_flags jsonb
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_youth record;
  v_aff record;
  v_state record;
  v_freshness text;
  v_share text;
  v_conditions jsonb;
  v_contacts jsonb;
  v_snapshot jsonb;
  v_sources jsonb;
  v_open_flags jsonb;
  v_hash_payload jsonb;
  v_hash text;
begin
  select id, first_name, last_name, identity_match_status, draft_revision
  into v_youth
  from public.youth_participants
  where id = p_youth_id;

  if not found then
    return;
  end if;

  select department, branch_raw, grade
  into v_aff
  from public.youth_affiliations
  where youth_id = p_youth_id
  order by is_active desc, created_at desc
  limit 1;

  select s.freshness_status, s.share_status
  into v_state
  from public.medical_case_state s
  where s.youth_id = p_youth_id;

  v_freshness := coalesce(v_state.freshness_status, 'not_verified');
  v_share := coalesce(v_state.share_status, 'unclear');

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

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'name', ct.name,
        'relation', ct.relation,
        'phone', ct.phone
      )
      order by ct.created_at asc, ct.id asc
    ),
    '[]'::jsonb
  )
  into v_contacts
  from public.medical_contacts ct
  where ct.youth_id = p_youth_id
    and ct.needs_review = false;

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

  v_hash_payload := jsonb_build_object(
    'snapshot', v_snapshot,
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
    v_open_flags;
end;
$$;

revoke all on function public.medical_compute_card_draft_internal(uuid) from public;

-- 4. Preview RPC for authorized approvers (returns exact DB-computed snapshot + revision + hash)
create or replace function public.medical_get_approval_preview(p_youth_id uuid)
returns table (
  draft_revision bigint,
  draft_hash text,
  snapshot jsonb,
  sources jsonb,
  freshness_status text,
  share_status text,
  open_flags jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.medical_can_approve_case(auth.uid(), p_youth_id) then
    raise exception 'forbidden';
  end if;

  return query
  select * from public.medical_compute_card_draft_internal(p_youth_id);
end;
$$;

revoke all on function public.medical_get_approval_preview(uuid) from public;
grant execute on function public.medical_get_approval_preview(uuid) to authenticated;

-- 5. Replace medical_approve_and_publish: NO client snapshot accepted; locks youth row FOR UPDATE
drop function if exists public.medical_approve_and_publish(uuid, jsonb, text, text);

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
set search_path = public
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

  -- Acquire row lock FIRST: serializes against all child-table triggers bumping draft_revision
  select y.draft_revision
  into v_locked_rev
  from public.youth_participants y
  where y.id = p_youth_id
  for update;

  if not found then
    raise exception 'not_found';
  end if;

  -- Re-check approval permission UNDER the lock (in case active affiliation just changed)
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

  select * into v_calc
  from public.medical_compute_card_draft_internal(p_youth_id);

  if v_calc.draft_hash is distinct from p_expected_draft_hash then
    raise exception 'stale_draft';
  end if;

  perform set_config('medical.in_approve_publish', '1', true);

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

revoke all on function public.medical_approve_and_publish(uuid, bigint, text) from public;
grant execute on function public.medical_approve_and_publish(uuid, bigint, text) to authenticated;

commit;
