-- Organizational document completeness gates for medical staff-card publish.
-- Extends medical_conditions with structured readiness fields and enforces
-- them inside medical_compute_card_draft_internal (authoritative RPC).
--
-- Parity: TS mirror in lib/medical/publishRequirements.ts + publishGatePolicy.ts
-- must match these blocker codes and N/A rules.
--
-- DOES NOT rewrite existing medical_approved_versions / published snapshots.
-- New gates apply to draft preview and future approve/publish only.
-- Does NOT touch trips / activity readiness modules.
-- Event-day equipment arrival/location/assignee are NOT publish blockers.
--
-- IMPACT: After apply, cases that previously passed share/freshness/contact
-- gates may be blocked until document sections are completed. Run a separate
-- read-only report for already-published cards; do not auto-unpublish.

begin;

alter table public.medical_conditions
  add column if not exists prevention_status text null
    check (prevention_status is null or prevention_status in ('required', 'not_needed', 'not_applicable')),
  add column if not exists event_recognition_signs text null,
  add column if not exists event_recognition_status text null
    check (event_recognition_status is null or event_recognition_status in ('required', 'not_applicable')),
  add column if not exists action_instructions_source_kind text null
    check (action_instructions_source_kind is null or action_instructions_source_kind in ('parent_said', 'from_document', 'other')),
  add column if not exists action_instructions_source_at date null,
  add column if not exists action_instructions_status text null
    check (action_instructions_status is null or action_instructions_status in ('required', 'not_applicable')),
  add column if not exists risk_source_kind text null
    check (risk_source_kind is null or risk_source_kind in ('parent_report', 'medical_document', 'documented_completion')),
  add column if not exists risk_source_at date null,
  add column if not exists equipment_description text null,
  add column if not exists equipment_location text null,
  add column if not exists equipment_availability_checker text null,
  add column if not exists equipment_training_required text null
    check (equipment_training_required is null or equipment_training_required in ('yes', 'no', 'not_provided', 'not_applicable', 'unclear')),
  add column if not exists equipment_training_plan text null,
  add column if not exists activity_support_needed text null
    check (activity_support_needed is null or activity_support_needed in ('yes', 'no', 'not_provided', 'not_applicable', 'unclear')),
  add column if not exists activity_support_notes text null,
  add column if not exists na_reasons jsonb null,
  add column if not exists requirement_statuses jsonb null;

-- Exceptional waive path (requirement_waivers) intentionally omitted — deferred
-- until organizational responsibility and evidence rules are defined. Do not
-- bypass document requirements via approve capability alone.

create or replace function public.medical_publish_source_label_insufficient(p_text text)
returns boolean
language sql
immutable
as $$
  select case
    when btrim(coalesce(p_text, '')) = '' then true
    when lower(btrim(p_text)) in (
      'מסמך', 'מסמך רפואי', 'דיווח', 'הורה', 'דיווח הורה', 'שיחה', 'אחר',
      'document', 'parent', 'other', 'from_document', 'parent_said'
    ) then true
    else false
  end;
$$;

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
    and c.provenance <> 'internal_note';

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
revoke all on function public.medical_publish_source_label_insufficient(text) from public, anon, authenticated;
grant execute on function public.medical_publish_source_label_insufficient(text) to authenticated, service_role;

commit;
