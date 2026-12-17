-- Atomic approve + publish, unpublish with reason, card-only read access, and audit logging.
-- Additive/surgical: touches ONLY medical_* tables/functions/policies. Zero changes to trips/profiles.

begin;

-- ---------------------------------------------------------------------------
-- Approve capability helper (active affiliation scope, or 'all' when no active affiliation)
-- ---------------------------------------------------------------------------
create or replace function public.medical_can_approve_case(actor_id uuid, p_youth_id uuid)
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
  if actor_id is null or p_youth_id is null then
    return false;
  end if;

  select s.department, s.branch_key into d, b
  from public.medical_youth_active_scope(p_youth_id) s;

  if d is null then
    return exists (
      select 1 from public.medical_user_grants g
      where g.user_id = actor_id
        and g.capability = 'approve'
        and g.scope_type = 'all'
    );
  end if;

  return public.medical_actor_has_capability(actor_id, 'approve', d, b);
end;
$$;

revoke all on function public.medical_can_approve_case(uuid, uuid) from public;
grant execute on function public.medical_can_approve_case(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Tighten RLS on approved versions & staff cards
-- ---------------------------------------------------------------------------
drop policy if exists medical_versions_select on public.medical_approved_versions;
create policy medical_versions_select on public.medical_approved_versions
for select using (
  public.medical_can_view_full_case(auth.uid(), youth_id)
  or (
    published = true
    and public.medical_can_view_staff_card(auth.uid(), youth_id)
    and exists (
      select 1 from public.medical_staff_cards c
      where c.youth_id = medical_approved_versions.youth_id
        and c.approved_version_id = medical_approved_versions.id
        and c.published = true
    )
  )
);

drop policy if exists medical_versions_write on public.medical_approved_versions;
create policy medical_versions_write on public.medical_approved_versions
for all using (public.medical_can_approve_case(auth.uid(), youth_id))
with check (public.medical_can_approve_case(auth.uid(), youth_id));

drop policy if exists medical_staff_cards_write on public.medical_staff_cards;
create policy medical_staff_cards_write on public.medical_staff_cards
for all using (public.medical_can_approve_case(auth.uid(), youth_id))
with check (public.medical_can_approve_case(auth.uid(), youth_id));

-- ---------------------------------------------------------------------------
-- Atomic approve + publish RPC
-- ---------------------------------------------------------------------------
create or replace function public.medical_approve_and_publish(
  p_youth_id uuid,
  p_snapshot jsonb,
  p_based_on_draft_hash text,
  p_current_draft_hash text
)
returns table (version_id uuid, approved_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_version_id uuid;
  v_approved_at timestamptz;
begin
  if v_actor is null or not public.medical_can_approve_case(v_actor, p_youth_id) then
    raise exception 'forbidden';
  end if;

  if p_based_on_draft_hash is null
     or btrim(p_based_on_draft_hash) = ''
     or p_based_on_draft_hash <> coalesce(p_current_draft_hash, '') then
    raise exception 'stale_draft';
  end if;

  insert into public.medical_approved_versions (
    youth_id, snapshot, based_on_draft_hash, approved_by, published
  ) values (
    p_youth_id, coalesce(p_snapshot, '{}'::jsonb), p_based_on_draft_hash, v_actor, true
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
     jsonb_build_object('based_on_draft_hash', p_based_on_draft_hash)),
    (v_actor, 'publish_staff_card', 'medical_staff_cards', v_version_id, p_youth_id,
     jsonb_build_object('approved_version_id', v_version_id));

  return query select v_version_id, v_approved_at;
end;
$$;

revoke all on function public.medical_approve_and_publish(uuid, jsonb, text, text) from public;
grant execute on function public.medical_approve_and_publish(uuid, jsonb, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Atomic unpublish RPC (requires reason + audit log)
-- ---------------------------------------------------------------------------
create or replace function public.medical_unpublish_staff_card(
  p_youth_id uuid,
  p_reason text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_version_id uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_actor is null or not public.medical_can_approve_case(v_actor, p_youth_id) then
    raise exception 'forbidden';
  end if;

  if v_reason = '' then
    raise exception 'reason_required';
  end if;

  select c.approved_version_id into v_version_id
  from public.medical_staff_cards c
  where c.youth_id = p_youth_id;

  if v_version_id is null then
    return false;
  end if;

  update public.medical_staff_cards
  set published = false, updated_at = now()
  where youth_id = p_youth_id;

  update public.medical_approved_versions
  set published = false,
      unpublished_at = now(),
      unpublished_by = v_actor,
      unpublish_reason = v_reason
  where id = v_version_id;

  insert into public.medical_audit_log (actor_id, action, target_type, target_id, youth_id, meta)
  values (
    v_actor, 'unpublish_staff_card', 'medical_staff_cards', v_version_id, p_youth_id,
    jsonb_build_object('reason', v_reason)
  );

  return true;
end;
$$;

revoke all on function public.medical_unpublish_staff_card(uuid, text) from public;
grant execute on function public.medical_unpublish_staff_card(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Scoped list of published staff cards (card-only safe: returns ONLY approved snapshot)
-- ---------------------------------------------------------------------------
create or replace function public.medical_list_published_staff_cards(p_query text default null)
returns table (
  youth_id uuid,
  approved_version_id uuid,
  approved_at timestamptz,
  snapshot jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.youth_id,
    c.approved_version_id,
    v.approved_at,
    v.snapshot
  from public.medical_staff_cards c
  join public.medical_approved_versions v on v.id = c.approved_version_id
  where c.published = true
    and v.published = true
    and auth.uid() is not null
    and public.medical_can_view_staff_card(auth.uid(), c.youth_id)
    and (
      p_query is null
      or btrim(p_query) = ''
      or coalesce(v.snapshot->>'first_name', '') ilike '%' || btrim(p_query) || '%'
      or coalesce(v.snapshot->>'last_name', '') ilike '%' || btrim(p_query) || '%'
      or coalesce(v.snapshot->>'branch_raw', '') ilike '%' || btrim(p_query) || '%'
      or coalesce(v.snapshot->>'department', '') ilike '%' || btrim(p_query) || '%'
    )
  order by v.approved_at desc;
$$;

revoke all on function public.medical_list_published_staff_cards(text) from public;
grant execute on function public.medical_list_published_staff_cards(text) to authenticated;

commit;
