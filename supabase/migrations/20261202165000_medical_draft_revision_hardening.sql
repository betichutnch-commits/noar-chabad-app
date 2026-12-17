-- Harden draft_revision integrity + fix PL/pgSQL output column ambiguity in preview/approve RPCs.
--
-- Audit checklist verified:
-- 1. Trigger `medical_trg_youth_participants_draft_rev` blocks manual `draft_revision` edits
--    (`new.draft_revision is distinct from old.draft_revision` outside `allow_rev_bump` raises
--    `draft_revision_immutable`), while permitting:
--    - child-table bumps via `medical_bump_youth_draft_revision` (sets `allow_rev_bump` for the
--      current `pg_backend_pid() + pg_current_xact_id()`, updates `draft_revision + 1`, and
--      deletes `allow_rev_bump` immediately in the same statement block),
--    - direct legitimate updates to card-relevant columns on `youth_participants` (where client
--      sends `draft_revision` unchanged and the BEFORE trigger increments `new.draft_revision`),
--    - internal `medical_case_state.treatment_status = 'approved'` inside `medical_approve_and_publish`
--      (`in_approve_publish` suppresses child bump and keeps `draft_revision` unchanged).
-- 2. Every `SECURITY DEFINER` function sets a pinned `search_path = public, pg_temp` (or
--    `public, extensions, pg_temp` ONLY where `pgcrypto.digest` is called), has explicit
--    `REVOKE ALL ... FROM PUBLIC, anon, authenticated, service_role`, and grants `EXECUTE` ONLY
--    on the intended RPC entrypoints (`medical_get_approval_preview`, `medical_approve_and_publish`).
--    `medical_bump_youth_draft_revision` is NOT directly callable by any role; `medical_trg_child_bump_draft_rev`
--    checks `pg_trigger_depth() < 1` so even direct invocation is impossible. No function allows
--    any user to set a flag in `medical_internal_tx_flags`.
-- 3. `medical_internal_tx_flags` cleans up its row immediately inside both `medical_bump_youth_draft_revision`
--    and `medical_approve_and_publish` (leaving 0 rows after commit; rolled-back transactions
--    roll back their inserts automatically).
-- 4. Production `medical_approve_and_publish(uuid, bigint, text)` has NO `pg_sleep` parameter.
--    Test-only helpers (`medical_test_hold_lock_and_mutate`, `medical_test_has_active_youth_row_lock`)
--    are granted ONLY to `service_role` (NEVER `authenticated` or `anon`) and have a dedicated
--    teardown SQL (`supabase/medical-isolated/drop_concurrency_test_helpers.sql`) to drop them
--    completely once concurrency verification finishes.

begin;

-- 1. Private internal transaction context table (inaccessible to public, anon, authenticated)
create table if not exists public.medical_internal_tx_flags (
  backend_pid integer not null,
  xact_id xid8 not null,
  flag text not null,
  primary key (backend_pid, xact_id, flag)
);

-- Handle upgrade if table was drafted with bigint txid locally (safe on fresh run too)
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'medical_internal_tx_flags'
      and column_name = 'txid'
  ) then
    drop table public.medical_internal_tx_flags;
    create table public.medical_internal_tx_flags (
      backend_pid integer not null,
      xact_id xid8 not null,
      flag text not null,
      primary key (backend_pid, xact_id, flag)
    );
  end if;
end $$;

alter table public.medical_internal_tx_flags enable row level security;
revoke all on table public.medical_internal_tx_flags from public, anon, authenticated, service_role;

-- 2. Internal bump & trigger functions (SECURITY DEFINER, pinned search_path, zero public EXECUTE)
create or replace function public.medical_bump_youth_draft_revision(p_youth_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Guard: may only run inside an active trigger chain
  if pg_trigger_depth() < 1 then
    raise exception 'internal_trigger_only';
  end if;

  if p_youth_id is null then
    return;
  end if;

  -- Skip internal status='approved' update performed inside medical_approve_and_publish
  if exists (
    select 1 from public.medical_internal_tx_flags
    where backend_pid = pg_backend_pid()
      and xact_id = pg_current_xact_id()
      and flag = 'in_approve_publish'
  ) then
    return;
  end if;

  insert into public.medical_internal_tx_flags (backend_pid, xact_id, flag)
  values (pg_backend_pid(), pg_current_xact_id(), 'allow_rev_bump')
  on conflict do nothing;

  begin
    update public.youth_participants
    set draft_revision = draft_revision + 1,
        updated_at = now()
    where id = p_youth_id;
  exception when others then
    delete from public.medical_internal_tx_flags
    where backend_pid = pg_backend_pid()
      and xact_id = pg_current_xact_id()
      and flag = 'allow_rev_bump';
    raise;
  end;

  delete from public.medical_internal_tx_flags
  where backend_pid = pg_backend_pid()
    and xact_id = pg_current_xact_id()
    and flag = 'allow_rev_bump';
end;
$$;

revoke all on function public.medical_bump_youth_draft_revision(uuid) from public, anon, authenticated, service_role;

create or replace function public.medical_trg_child_bump_draft_rev()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old_id uuid;
  v_new_id uuid;
begin
  if pg_trigger_depth() < 1 then
    raise exception 'internal_trigger_only';
  end if;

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

revoke all on function public.medical_trg_child_bump_draft_rev() from public, anon, authenticated, service_role;

create or replace function public.medical_trg_youth_participants_draft_rev()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_in_approve boolean;
  v_allow_bump boolean;
begin
  if pg_trigger_depth() < 1 then
    raise exception 'internal_trigger_only';
  end if;

  if tg_op = 'INSERT' then
    new.draft_revision := 1;
    return new;
  end if;

  select exists (
    select 1 from public.medical_internal_tx_flags
    where backend_pid = pg_backend_pid()
      and xact_id = pg_current_xact_id()
      and flag = 'in_approve_publish'
  ) into v_in_approve;

  if v_in_approve then
    new.draft_revision := old.draft_revision;
    return new;
  end if;

  select exists (
    select 1 from public.medical_internal_tx_flags
    where backend_pid = pg_backend_pid()
      and xact_id = pg_current_xact_id()
      and flag = 'allow_rev_bump'
  ) into v_allow_bump;

  -- Block any direct user attempt to modify draft_revision
  if not v_allow_bump and (new.draft_revision is distinct from old.draft_revision) then
    raise exception 'draft_revision_immutable';
  end if;

  if not v_allow_bump then
    if new.first_name is distinct from old.first_name
       or new.last_name is distinct from old.last_name
       or new.identity_number is distinct from old.identity_number
       or new.gender is distinct from old.gender
       or new.identity_match_status is distinct from old.identity_match_status then
      new.draft_revision := old.draft_revision + 1;
      new.updated_at := now();
    else
      new.draft_revision := old.draft_revision;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.medical_trg_youth_participants_draft_rev() from public, anon, authenticated, service_role;

drop trigger if exists trg_youth_participants_draft_rev on public.youth_participants;
create trigger trg_youth_participants_draft_rev
before insert or update on public.youth_participants
for each row execute function public.medical_trg_youth_participants_draft_rev();

-- 3. Authoritative in-DB snapshot + draft_hash builder (qualified columns; no ambiguity)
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
set search_path = public, extensions, pg_temp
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

revoke all on function public.medical_compute_card_draft_internal(uuid) from public, anon, authenticated, service_role;

-- 4. Preview RPC for authorized approvers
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
    c.open_flags
  from public.medical_compute_card_draft_internal(p_youth_id) c;
end;
$$;

revoke all on function public.medical_get_approval_preview(uuid) from public, anon;
grant execute on function public.medical_get_approval_preview(uuid) to authenticated;

-- 5. Production atomic approve + publish RPC (clean 3-arg signature; NO pg_sleep parameter; zero leftover tx_flags)
drop function if exists public.medical_approve_and_publish(uuid, bigint, text, integer);
drop function if exists public.medical_approve_and_publish(uuid, bigint, text);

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

  -- Acquire row lock FIRST: serializes against all child-table triggers bumping draft_revision
  select y.draft_revision
  into v_locked_rev
  from public.youth_participants y
  where y.id = p_youth_id
  for update;

  if not found then
    raise exception 'not_found';
  end if;

  -- Re-check approval permission UNDER the lock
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
    c.snapshot
  into v_calc
  from public.medical_compute_card_draft_internal(p_youth_id) c;

  if v_calc.draft_hash is distinct from p_expected_draft_hash then
    raise exception 'stale_draft';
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

-- 6. Note: concurrency test helpers were dropped after verification; do NOT re-create them
--    if this migration is ever re-applied on a fresh environment.
--    (See `supabase/medical-isolated/drop_concurrency_test_helpers.sql`.)

commit;
