-- Medical AI assist queue (mock provider). Not applied by the agent.
-- View: medical_can_view_full_case. Write: medical_can_edit_case (intake scope only).
-- view_full_case alone cannot insert or accept. Accept is one transaction.

begin;

create extension if not exists pgcrypto;

alter table public.medical_conditions
  add column if not exists section_field_origins jsonb not null default '{}'::jsonb;

create or replace function public.medical_can_edit_case(actor_id uuid, p_youth_id uuid)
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
        and g.capability = 'intake'
        and g.scope_type = 'all'
    );
  end if;

  return public.medical_actor_has_capability(actor_id, 'intake', d, b);
end;
$$;

revoke all on function public.medical_can_edit_case(uuid, uuid) from public;
grant execute on function public.medical_can_edit_case(uuid, uuid) to authenticated;

create table if not exists public.medical_ai_suggestion_runs (
  id uuid primary key,
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  condition_id uuid not null references public.medical_conditions(id) on delete cascade,
  parent_report_id uuid not null references public.medical_parent_reports(id) on delete cascade,
  provider text not null check (provider = 'mock'),
  model text null,
  status text not null default 'completed',
  input_fingerprint text null,
  created_by uuid null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.medical_ai_suggestions (
  id uuid primary key,
  run_id uuid not null references public.medical_ai_suggestion_runs(id) on delete cascade,
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  condition_id uuid not null references public.medical_conditions(id) on delete cascade,
  parent_report_id uuid not null references public.medical_parent_reports(id) on delete cascade,
  target_field text not null check (target_field in (
    'exposure_modes', 'past_events_background', 'prevention_and_equipment', 'symptom_instructions'
  )),
  proposed_text text not null,
  final_text text null,
  source_answer_refs jsonb not null default '[]'::jsonb,
  source_answer_hash text not null,
  baseline_field_value text not null default '',
  baseline_field_origin text not null check (baseline_field_origin in ('empty', 'import_draft', 'human', 'ai_accepted')),
  status text not null check (status in ('pending', 'accepted', 'edited', 'rejected', 'blocked')),
  source_valid boolean not null default false,
  demo_banner text null,
  reviewed_by uuid null references auth.users(id),
  reviewed_at timestamptz null,
  applied_at timestamptz null,
  created_by uuid null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.medical_ai_followup_questions (
  id uuid primary key,
  run_id uuid not null references public.medical_ai_suggestion_runs(id) on delete cascade,
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  condition_id uuid not null references public.medical_conditions(id) on delete cascade,
  kind text not null check (kind in ('gap', 'missing')),
  question_text text not null,
  related_field_keys jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open', 'dismissed', 'asked_parent')),
  created_at timestamptz not null default now()
);

alter table public.medical_ai_suggestion_runs enable row level security;
alter table public.medical_ai_suggestions enable row level security;
alter table public.medical_ai_followup_questions enable row level security;

create policy medical_ai_runs_select on public.medical_ai_suggestion_runs
  for select using (public.medical_can_view_full_case(auth.uid(), youth_id));
create policy medical_ai_runs_insert on public.medical_ai_suggestion_runs
  for insert with check (public.medical_can_edit_case(auth.uid(), youth_id));

create policy medical_ai_suggestions_select on public.medical_ai_suggestions
  for select using (public.medical_can_view_full_case(auth.uid(), youth_id));
create policy medical_ai_suggestions_insert on public.medical_ai_suggestions
  for insert with check (public.medical_can_edit_case(auth.uid(), youth_id));
create policy medical_ai_suggestions_update on public.medical_ai_suggestions
  for update using (public.medical_can_edit_case(auth.uid(), youth_id))
  with check (public.medical_can_edit_case(auth.uid(), youth_id));

create policy medical_ai_followups_select on public.medical_ai_followup_questions
  for select using (public.medical_can_view_full_case(auth.uid(), youth_id));
create policy medical_ai_followups_insert on public.medical_ai_followup_questions
  for insert with check (public.medical_can_edit_case(auth.uid(), youth_id));
create policy medical_ai_followups_update on public.medical_ai_followup_questions
  for update using (public.medical_can_edit_case(auth.uid(), youth_id))
  with check (public.medical_can_edit_case(auth.uid(), youth_id));

create or replace function public.medical_ai_accept_suggestion(
  p_suggestion_id uuid,
  p_final_text text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_sug public.medical_ai_suggestions%rowtype;
  v_cond public.medical_conditions%rowtype;
  v_report public.medical_parent_reports%rowtype;
  v_current text;
  v_origin text;
  v_written text;
  v_ref jsonb;
  v_key text;
  v_excerpt text;
  v_answer text;
  v_hash text;
  v_status text;
begin
  if v_actor is null then
    raise exception using message = 'forbidden';
  end if;

  select * into v_sug
  from public.medical_ai_suggestions
  where id = p_suggestion_id
  for update;

  if not found then
    raise exception using message = 'not_found';
  end if;

  if not public.medical_can_edit_case(v_actor, v_sug.youth_id) then
    raise exception using message = 'forbidden';
  end if;

  if v_sug.applied_at is not null or v_sug.status in ('accepted', 'edited') then
    raise exception using message = 'already_applied';
  end if;

  if v_sug.status <> 'pending' or v_sug.source_valid is not true then
    raise exception using message = 'invalid_source';
  end if;

  if jsonb_typeof(v_sug.source_answer_refs) <> 'array' or jsonb_array_length(v_sug.source_answer_refs) = 0 then
    raise exception using message = 'invalid_source';
  end if;

  select * into v_cond
  from public.medical_conditions
  where id = v_sug.condition_id
    and youth_id = v_sug.youth_id
  for update;

  if not found then
    raise exception using message = 'not_found';
  end if;

  select * into v_report
  from public.medical_parent_reports
  where id = v_sug.parent_report_id
    and youth_id = v_sug.youth_id;

  if not found then
    raise exception using message = 'invalid_source';
  end if;

  perform 1 from public.youth_participants where id = v_sug.youth_id for update;

  v_current := btrim(coalesce(
    case v_sug.target_field
      when 'exposure_modes' then v_cond.exposure_modes
      when 'past_events_background' then v_cond.past_events_background
      when 'prevention_and_equipment' then v_cond.prevention_and_equipment
      when 'symptom_instructions' then v_cond.symptom_instructions
      else null
    end,
    ''
  ));

  v_origin := coalesce(v_cond.section_field_origins ->> v_sug.target_field, case when v_current = '' then 'empty' else 'human' end);

  if v_origin not in ('empty', 'import_draft') then
    raise exception using message = 'human_field';
  end if;

  if v_current is distinct from btrim(coalesce(v_sug.baseline_field_value, ''))
     or v_origin is distinct from v_sug.baseline_field_origin then
    raise exception using message = 'stale_field';
  end if;

  v_hash := encode(digest('', 'sha256'), 'hex');
  -- Rebuilt below from sorted refs; start from empty and fold in SQL via string_agg.
  select encode(digest(coalesce(string_agg(
    (ref->>'field_key') || E'\n' || coalesce(v_report.raw_answers ->> (ref->>'field_key'), '') || E'\n',
    '' order by (ref->>'field_key')
  ), ''), 'sha256'), 'hex')
  into v_hash
  from jsonb_array_elements(v_sug.source_answer_refs) ref;

  if v_hash is distinct from v_sug.source_answer_hash then
    raise exception using message = 'stale_source';
  end if;

  for v_ref in select value from jsonb_array_elements(v_sug.source_answer_refs)
  loop
    v_key := v_ref->>'field_key';
    v_excerpt := btrim(coalesce(v_ref->>'excerpt', ''));
    if v_sug.parent_report_id::text is distinct from coalesce(v_ref->>'parent_report_id', '') then
      raise exception using message = 'invalid_source';
    end if;
    if v_excerpt = '' then
      raise exception using message = 'invalid_source';
    end if;
    if v_key = 'other_avoid' or v_key is null then
      raise exception using message = 'invalid_source';
    end if;
    if v_sug.target_field = 'exposure_modes' and v_key is distinct from 'allergy_exposure_mode' then
      raise exception using message = 'invalid_source';
    end if;
    if v_sug.target_field = 'past_events_background'
       and v_key not in ('allergy_past_reactions', 'other_past_reactions') then
      raise exception using message = 'invalid_source';
    end if;
    if v_sug.target_field in ('prevention_and_equipment', 'symptom_instructions') then
      raise exception using message = 'invalid_source';
    end if;
    if v_cond.condition_kind = 'allergy' and v_key not like 'allergy_%' then
      raise exception using message = 'invalid_source';
    end if;
    if v_cond.condition_kind = 'other_sensitivity' and v_key not like 'other_%' then
      raise exception using message = 'invalid_source';
    end if;
    v_answer := btrim(coalesce(v_report.raw_answers ->> v_key, ''));
    if v_answer = '' or position(v_excerpt in v_answer) = 0 then
      raise exception using message = 'invalid_source';
    end if;
  end loop;

  v_written := btrim(coalesce(p_final_text, v_sug.proposed_text));
  if v_written = '' then
    raise exception using message = 'invalid_source';
  end if;

  if v_sug.target_field = 'exposure_modes' then
    update public.medical_conditions
    set exposure_modes = v_written,
        section_field_origins = section_field_origins || jsonb_build_object('exposure_modes', 'ai_accepted'),
        updated_by = v_actor,
        updated_at = now()
    where id = v_cond.id;
  elsif v_sug.target_field = 'past_events_background' then
    update public.medical_conditions
    set past_events_background = v_written,
        section_field_origins = section_field_origins || jsonb_build_object('past_events_background', 'ai_accepted'),
        updated_by = v_actor,
        updated_at = now()
    where id = v_cond.id;
  elsif v_sug.target_field = 'prevention_and_equipment' then
    update public.medical_conditions
    set prevention_and_equipment = v_written,
        section_field_origins = section_field_origins || jsonb_build_object('prevention_and_equipment', 'ai_accepted'),
        updated_by = v_actor,
        updated_at = now()
    where id = v_cond.id;
  else
    update public.medical_conditions
    set symptom_instructions = v_written,
        section_field_origins = section_field_origins || jsonb_build_object('symptom_instructions', 'ai_accepted'),
        updated_by = v_actor,
        updated_at = now()
    where id = v_cond.id;
  end if;

  v_status := case when v_written is distinct from btrim(v_sug.proposed_text) then 'edited' else 'accepted' end;

  update public.medical_ai_suggestions
  set status = v_status,
      final_text = v_written,
      applied_at = now(),
      reviewed_by = v_actor,
      reviewed_at = now()
  where id = v_sug.id
    and applied_at is null;

  if not found then
    raise exception using message = 'already_applied';
  end if;

  return jsonb_build_object(
    'ok', true,
    'code', 'applied',
    'status', v_status,
    'published', false
  );
end;
$$;

revoke all on function public.medical_ai_accept_suggestion(uuid, text) from public;
grant execute on function public.medical_ai_accept_suggestion(uuid, text) to authenticated;

commit;
