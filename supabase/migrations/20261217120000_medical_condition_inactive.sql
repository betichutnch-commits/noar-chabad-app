-- Medical condition active/inactive lifecycle for staff documentation.
-- SHOW BEFORE APPLY. Does not rewrite published medical_approved_versions.
-- Parent submit never auto-inactivates; only explicit staff action via RPC.
-- Filters inactive conditions out of draft snapshot + publish blockers.

begin;

alter table public.medical_conditions
  add column if not exists is_active boolean not null default true,
  add column if not exists inactive_at timestamptz null,
  add column if not exists inactive_by uuid null references auth.users(id) on delete set null,
  add column if not exists inactive_reason text null,
  add column if not exists inactive_source_kind text null
    check (
      inactive_source_kind is null
      or inactive_source_kind in (
        'staff_documented',
        'parent_clarification',
        'medical_document',
        'other'
      )
    ),
  add column if not exists inactive_source_note text null,
  add column if not exists reactivated_at timestamptz null,
  add column if not exists reactivated_by uuid null references auth.users(id) on delete set null;

alter table public.medical_conditions
  drop constraint if exists medical_conditions_inactive_audit_chk;

alter table public.medical_conditions
  add constraint medical_conditions_inactive_audit_chk check (
    (
      is_active = true
    )
    or (
      is_active = false
      and inactive_at is not null
      and inactive_by is not null
      and btrim(coalesce(inactive_reason, '')) <> ''
      and inactive_source_kind is not null
      and btrim(coalesce(inactive_source_note, '')) <> ''
    )
  );

create table if not exists public.medical_condition_status_events (
  id uuid primary key default gen_random_uuid(),
  condition_id uuid not null references public.medical_conditions(id) on delete cascade,
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  action text not null check (action in ('deactivate', 'reactivate')),
  reason text not null,
  source_kind text not null
    check (source_kind in ('staff_documented', 'parent_clarification', 'medical_document', 'other')),
  source_note text not null,
  actor_id uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists medical_condition_status_events_cond_idx
  on public.medical_condition_status_events (condition_id, created_at desc);
create index if not exists medical_condition_status_events_youth_idx
  on public.medical_condition_status_events (youth_id, created_at desc);

alter table public.medical_condition_status_events enable row level security;

drop policy if exists medical_condition_status_events_select on public.medical_condition_status_events;
create policy medical_condition_status_events_select
  on public.medical_condition_status_events
  for select
  using (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_condition_status_events_insert on public.medical_condition_status_events;
create policy medical_condition_status_events_insert
  on public.medical_condition_status_events
  for insert
  with check (
    public.medical_can_edit_case(auth.uid(), youth_id)
    and actor_id = auth.uid()
  );

-- Block direct client UPDATEs of active/inactive audit columns (RPC-only).
create or replace function public.medical_trg_condition_active_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
    and (
      new.is_active is distinct from old.is_active
      or new.inactive_at is distinct from old.inactive_at
      or new.inactive_by is distinct from old.inactive_by
      or new.inactive_reason is distinct from old.inactive_reason
      or new.inactive_source_kind is distinct from old.inactive_source_kind
      or new.inactive_source_note is distinct from old.inactive_source_note
      or new.reactivated_at is distinct from old.reactivated_at
      or new.reactivated_by is distinct from old.reactivated_by
    )
    and coalesce(current_setting('medical.allow_condition_active_change', true), '') <> '1'
  then
    raise exception 'condition_active_change_via_rpc_only';
  end if;
  return new;
end;
$$;

drop trigger if exists medical_trg_condition_active_guard on public.medical_conditions;
create trigger medical_trg_condition_active_guard
  before update on public.medical_conditions
  for each row
  execute function public.medical_trg_condition_active_guard();

-- Authoritative staff action: sets actor server-side, bumps draft via child trigger.
create or replace function public.medical_set_condition_active_status(
  p_condition_id uuid,
  p_is_active boolean,
  p_reason text,
  p_source_kind text,
  p_source_note text
)
returns public.medical_conditions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.medical_conditions%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_note text := btrim(coalesce(p_source_note, ''));
  v_kind text := btrim(coalesce(p_source_kind, ''));
  v_action text;
begin
  if v_actor is null then
    raise exception 'forbidden';
  end if;
  if p_condition_id is null then
    raise exception 'missing_condition_id';
  end if;
  if v_reason = '' then
    raise exception 'missing_reason';
  end if;
  if v_note = '' then
    raise exception 'missing_source_note';
  end if;
  if v_kind not in ('staff_documented', 'parent_clarification', 'medical_document', 'other') then
    raise exception 'invalid_source_kind';
  end if;

  select * into v_row
  from public.medical_conditions
  where id = p_condition_id
  for update;

  if not found then
    raise exception 'not_found';
  end if;

  if not public.medical_can_edit_case(v_actor, v_row.youth_id) then
    raise exception 'forbidden';
  end if;

  if p_is_active and v_row.is_active then
    return v_row;
  end if;
  if (not p_is_active) and (not v_row.is_active) then
    return v_row;
  end if;

  perform set_config('medical.allow_condition_active_change', '1', true);

  if p_is_active then
    v_action := 'reactivate';
    update public.medical_conditions
    set
      is_active = true,
      reactivated_at = now(),
      reactivated_by = v_actor
    where id = p_condition_id
    returning * into v_row;
  else
    v_action := 'deactivate';
    update public.medical_conditions
    set
      is_active = false,
      inactive_at = now(),
      inactive_by = v_actor,
      inactive_reason = v_reason,
      inactive_source_kind = v_kind,
      inactive_source_note = v_note,
      reactivated_at = null,
      reactivated_by = null
    where id = p_condition_id
    returning * into v_row;
  end if;

  insert into public.medical_condition_status_events (
    condition_id, youth_id, action, reason, source_kind, source_note, actor_id
  ) values (
    v_row.id, v_row.youth_id, v_action, v_reason, v_kind, v_note, v_actor
  );

  insert into public.medical_audit_log (actor_id, action, target_type, target_id, youth_id, meta)
  values (
    v_actor,
    case when p_is_active then 'condition_reactivated' else 'condition_deactivated' end,
    'medical_condition',
    v_row.id,
    v_row.youth_id,
    jsonb_build_object(
      'reason', v_reason,
      'source_kind', v_kind,
      'source_note', v_note
    )
  );

  return v_row;
end;
$$;

revoke all on function public.medical_set_condition_active_status(uuid, boolean, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.medical_set_condition_active_status(uuid, boolean, text, text, text)
  to authenticated;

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
  v_cond record;
  v_na_reason text;
  v_exposure text;
  v_triggers text;
  v_equip_desc text;
  v_origin text;
  v_support text;
begin
  select yp.id, yp.first_name, yp.last_name, yp.identity_match_status, yp.draft_revision, yp.identity_number
  into v_youth
  from public.youth_participants yp
  where yp.id = p_youth_id;

  if not found then
    return;
  end if;

  select ya.department, ya.branch_raw, ya.grade, ya.is_active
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
        'id', c.id,
        'condition_kind', c.condition_kind,
        'description_raw', c.description_raw,
        'triggers_raw', c.triggers_raw,
        'life_threatening', c.life_threatening,
        'risk_determination_source', c.risk_determination_source,
        'risk_source_kind', c.risk_source_kind,
        'risk_source_at', c.risk_source_at,
        'exposure_modes', c.exposure_modes,
        'past_events_background', c.past_events_background,
        'prevention_and_equipment', c.prevention_and_equipment,
        'prevention_status', c.prevention_status,
        'equipment_needed', c.equipment_needed,
        'brings_own_equipment', c.brings_own_equipment,
        'equipment_description', c.equipment_description,
        'equipment_location', c.equipment_location,
        'equipment_availability_checker', c.equipment_availability_checker,
        'equipment_training_required', c.equipment_training_required,
        'equipment_training_plan', c.equipment_training_plan,
        'event_recognition_signs', c.event_recognition_signs,
        'event_recognition_status', c.event_recognition_status,
        'symptom_instructions', c.symptom_instructions,
        'symptom_instructions_origin', c.symptom_instructions_origin,
        'action_instructions_source_kind', c.action_instructions_source_kind,
        'action_instructions_source_at', c.action_instructions_source_at,
        'action_instructions_status', c.action_instructions_status,
        'activity_support_needed', c.activity_support_needed,
        'activity_support_notes', c.activity_support_notes,
        'school_aide', c.school_aide,
        'recognizes_symptoms', c.recognizes_symptoms,
        'na_reasons', c.na_reasons
      )
      order by c.created_at asc, c.id asc
    ),
    '[]'::jsonb
  )
  into v_conditions
  from public.medical_conditions c
  where c.youth_id = p_youth_id
    and c.provenance <> 'internal_note'
    and coalesce(c.is_active, true) = true;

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

  -- Identity / affiliation
  if coalesce(v_youth.identity_match_status, 'ok') = 'conflict'
     or exists (
       select 1 from public.medical_flags f
       where f.youth_id = p_youth_id and f.status = 'open' and f.code = 'identity_conflict'
     ) then
    v_blockers := v_blockers || jsonb_build_array(
      jsonb_build_object('code', 'identity_conflict_open', 'message', 'סתירת זהות פתוחה חוסמת פרסום')
    );
  elsif btrim(coalesce(v_youth.first_name, '') || coalesce(v_youth.last_name, '')) = ''
        or v_aff is null or coalesce(v_aff.is_active, false) = false then
    v_blockers := v_blockers || jsonb_build_array(
      jsonb_build_object('code', 'identity_or_affiliation_missing', 'message', 'נדרשים זהות ברורה ושיוך ארגוני פעיל')
    );
  end if;

  if not v_share_documented then
    v_blockers := v_blockers || jsonb_build_array(
      jsonb_build_object(
        'code', 'share_status_not_granted',
        'message', 'נדרש אישור שיתוף מתועד: מקור, מועד, מול מי ומה אושר'
      )
    );
  end if;

  if not v_freshness_documented then
    v_blockers := v_blockers || jsonb_build_array(
      jsonb_build_object(
        'code', 'freshness_not_verified',
        'message', 'נדרש אימות עדכניות מתועד מול ההורה: מקור, מועד, מול מי ומה אומת'
      )
    );
  end if;

  if coalesce(v_verified_contact_count, 0) < 1 then
    v_blockers := v_blockers || jsonb_build_array(
      jsonb_build_object(
        'code', 'no_verified_contact',
        'message', 'נדרש לפחות איש קשר אחד מאומת: שם, קרבה, טלפון תקין ותיעוד אימות'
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

  -- Per-condition organizational document gates (no clinical keyword validation)
  for v_cond in
    select *
    from public.medical_conditions c
    where c.youth_id = p_youth_id
      and c.provenance <> 'internal_note'
    and coalesce(c.is_active, true) = true
  loop
    if btrim(coalesce(v_cond.description_raw, '')) = '' then
      v_blockers := v_blockers || jsonb_build_array(
        jsonb_build_object(
          'code', 'condition_description_missing',
          'message', 'חסר תיאור ברור למצב רפואי',
          'condition_id', v_cond.id
        )
      );
    end if;

    if v_cond.condition_kind = 'allergy' and btrim(coalesce(v_cond.triggers_raw, '')) = '' then
      v_blockers := v_blockers || jsonb_build_array(
        jsonb_build_object(
          'code', 'allergy_triggers_missing',
          'message', 'חסרה רשימת חומרים אלרגניים',
          'condition_id', v_cond.id
        )
      );
    end if;

    -- Risk severity
    if v_cond.life_threatening in ('not_provided', 'unclear') then
      v_blockers := v_blockers || jsonb_build_array(
        jsonb_build_object(
          'code', 'risk_severity_unclear',
          'message', 'חומרת הסיכון אינה מפורשת',
          'condition_id', v_cond.id
        )
      );
    elsif v_cond.life_threatening = 'not_applicable' then
      if v_cond.condition_kind = 'allergy' then
        v_blockers := v_blockers || jsonb_build_array(
          jsonb_build_object(
            'code', 'risk_severity_na_not_allowed',
            'message', 'באלרגיה אין פטור מחומרת סיכון — יש להשלים כן/לא עם מקור',
            'condition_id', v_cond.id
          )
        );
      else
        v_na_reason := btrim(coalesce(v_cond.na_reasons->>'risk_severity', ''));
        if v_na_reason = '' then
          v_blockers := v_blockers || jsonb_build_array(
            jsonb_build_object(
              'code', 'risk_severity_na_without_reason',
              'message', 'סומן לא רלוונטי לחומרה בלי נימוק',
              'condition_id', v_cond.id
            )
          );
        end if;
      end if;
    elsif v_cond.life_threatening in ('yes', 'no') then
      if coalesce(v_cond.risk_source_kind, '') not in ('parent_report', 'medical_document', 'documented_completion')
         or public.medical_publish_source_label_insufficient(v_cond.risk_determination_source)
         or (
           v_cond.risk_source_at is null
           and btrim(coalesce(v_cond.completion_basis, '')) = ''
         ) then
        v_blockers := v_blockers || jsonb_build_array(
          jsonb_build_object(
            'code', 'risk_source_missing',
            'message', 'חסר קישור מקור מתועד לחומרת הסיכון',
            'condition_id', v_cond.id
          )
        );
      end if;
    end if;

    -- Exposure (allergy only; no free-text N/A)
    if v_cond.condition_kind = 'allergy' then
      v_exposure := btrim(coalesce(v_cond.exposure_modes, ''));
      v_triggers := btrim(coalesce(v_cond.triggers_raw, ''));
      if v_exposure = '' then
        v_blockers := v_blockers || jsonb_build_array(
          jsonb_build_object(
            'code', 'missing_exposure_modes',
            'message', 'חסרות דרכי חשיפה לאלרגיה',
            'condition_id', v_cond.id
          )
        );
      elsif v_triggers <> '' and lower(v_exposure) = lower(v_triggers) then
        v_blockers := v_blockers || jsonb_build_array(
          jsonb_build_object(
            'code', 'exposure_equals_trigger',
            'message', 'דרך החשיפה זהה לשם החומר',
            'condition_id', v_cond.id
          )
        );
      end if;
    end if;

    -- Prevention
    if coalesce(v_cond.prevention_status, 'required') in ('not_needed', 'not_applicable') then
      v_na_reason := btrim(coalesce(v_cond.na_reasons->>'prevention', coalesce(v_cond.prevention_and_equipment, '')));
      if v_na_reason = '' then
        v_blockers := v_blockers || jsonb_build_array(
          jsonb_build_object(
            'code', 'prevention_not_needed_undocumented',
            'message', 'סומן שאין צורך במניעה בלי תיעוד',
            'condition_id', v_cond.id
          )
        );
      end if;
    elsif btrim(coalesce(v_cond.prevention_and_equipment, '')) = '' then
      v_blockers := v_blockers || jsonb_build_array(
        jsonb_build_object(
          'code', 'prevention_missing',
          'message', 'חסר פירוט מניעה והיערכות',
          'condition_id', v_cond.id
        )
      );
    end if;

    -- Event recognition
    if coalesce(v_cond.event_recognition_status, 'required') = 'not_applicable' then
      if v_cond.condition_kind = 'allergy' then
        v_blockers := v_blockers || jsonb_build_array(
          jsonb_build_object(
            'code', 'event_recognition_na_not_allowed',
            'message', 'באלרגיה אין פטור מסימני זיהוי — יש להשלים לפי המקור',
            'condition_id', v_cond.id
          )
        );
      else
        v_na_reason := btrim(coalesce(v_cond.na_reasons->>'event_recognition', ''));
        if v_na_reason = '' then
          v_blockers := v_blockers || jsonb_build_array(
            jsonb_build_object(
              'code', 'event_recognition_na_without_reason',
              'message', 'סימני זיהוי סומנו לא רלוונטיים בלי נימוק',
              'condition_id', v_cond.id
            )
          );
        end if;
      end if;
    elsif btrim(coalesce(v_cond.event_recognition_signs, '')) = '' then
      v_blockers := v_blockers || jsonb_build_array(
        jsonb_build_object(
          'code', 'event_recognition_missing',
          'message', 'חסרים סימנים לזיהוי אירוע לצוות',
          'condition_id', v_cond.id
        )
      );
    end if;

    -- Action instructions: text + identified source + source date
    if coalesce(v_cond.action_instructions_status, 'required') = 'not_applicable' then
      if v_cond.condition_kind = 'allergy' then
        v_blockers := v_blockers || jsonb_build_array(
          jsonb_build_object(
            'code', 'action_instructions_na_not_allowed',
            'message', 'באלרגיה אין פטור מהנחיות פעולה — יש להשלים לפי המקור',
            'condition_id', v_cond.id
          )
        );
      else
        v_na_reason := btrim(coalesce(v_cond.na_reasons->>'action_instructions', ''));
        if v_na_reason = '' then
          v_blockers := v_blockers || jsonb_build_array(
            jsonb_build_object(
              'code', 'action_instructions_na_without_reason',
              'message', 'הנחיות פעולה סומנו לא רלוונטיות בלי נימוק',
              'condition_id', v_cond.id
            )
          );
        end if;
      end if;
    elsif btrim(coalesce(v_cond.symptom_instructions, '')) = '' then
      v_blockers := v_blockers || jsonb_build_array(
        jsonb_build_object(
          'code', 'action_instructions_missing',
          'message', 'חסרות הנחיות פעולה במקרה אירוע',
          'condition_id', v_cond.id
        )
      );
    else
      v_origin := btrim(coalesce(v_cond.symptom_instructions_origin, ''));
      if coalesce(v_cond.action_instructions_source_kind, '') not in ('parent_said', 'from_document', 'other')
         or v_cond.action_instructions_source_at is null
         or public.medical_publish_source_label_insufficient(v_origin) then
        v_blockers := v_blockers || jsonb_build_array(
          jsonb_build_object(
            'code', 'action_instructions_source_incomplete',
            'message', 'חסר מקור מזוהה ומועד להנחיות הפעולה',
            'condition_id', v_cond.id
          )
        );
      end if;
    end if;

    -- Equipment: document requirements + responsibility. Location/arrival are NOT blockers.
    -- Exemption only when explicitly not required (`no` or documented not_applicable).
    -- na_reasons never overrides equipment_needed = yes.
    if v_cond.equipment_needed in ('not_provided', 'unclear') then
      v_blockers := v_blockers || jsonb_build_array(
        jsonb_build_object(
          'code', 'equipment_needed_unclear',
          'message', 'לא ברור אם נדרש ציוד או טיפול',
          'condition_id', v_cond.id
        )
      );
    elsif v_cond.equipment_needed = 'yes' then
      v_equip_desc := btrim(coalesce(
        nullif(v_cond.equipment_description, ''),
        v_cond.prevention_and_equipment
      ));
      if v_equip_desc = ''
         or v_cond.brings_own_equipment in ('not_provided', 'unclear')
         or btrim(coalesce(v_cond.equipment_availability_checker, '')) = ''
         or (
           coalesce(v_cond.equipment_training_required, 'not_provided') = 'yes'
           and btrim(coalesce(v_cond.equipment_training_plan, '')) = ''
         ) then
        v_blockers := v_blockers || jsonb_build_array(
          jsonb_build_object(
            'code', 'equipment_details_missing',
            'message', 'חסר פירוט דרישות ציוד/סידור אחריות — פטור אינו עוקף תשובת «נדרש»',
            'condition_id', v_cond.id
          )
        );
      end if;
    elsif v_cond.equipment_needed = 'not_applicable' then
      v_na_reason := btrim(coalesce(v_cond.na_reasons->>'equipment', ''));
      if v_na_reason = '' then
        v_blockers := v_blockers || jsonb_build_array(
          jsonb_build_object(
            'code', 'equipment_na_without_reason',
            'message', 'פטור ציוד דורש תיעוד מפורש שאינו נדרש',
            'condition_id', v_cond.id
          )
        );
      end if;
    end if;
    -- equipment_needed = 'no' → explicit not required, no further document blockers.

    -- Activity support: not_needed vs not_checked; school_aide requires documented decision
    v_support := coalesce(v_cond.activity_support_needed, 'not_provided');
    if coalesce(v_cond.school_aide, 'not_provided') = 'yes'
       and v_support in ('not_provided', 'unclear') then
      v_blockers := v_blockers || jsonb_build_array(
        jsonb_build_object(
          'code', 'activity_support_decision_required',
          'message', 'דווחה סייעת בביה״ס — נדרשת הכרעה מתועדת על צורכי פעילות (בלי הסקה אוטומטית)',
          'condition_id', v_cond.id
        )
      );
    elsif v_support = 'yes' and btrim(coalesce(v_cond.activity_support_notes, '')) = '' then
      v_blockers := v_blockers || jsonb_build_array(
        jsonb_build_object(
          'code', 'activity_support_missing',
          'message', 'נדרשת השגחה/סיוע בפעילות אך חסר פירוט',
          'condition_id', v_cond.id
        )
      );
    end if;
  end loop;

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

commit;
