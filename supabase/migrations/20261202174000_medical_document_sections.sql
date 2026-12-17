-- Add structured document sections per medical condition so staff can save
-- documented completions per sensitivity WITHOUT mutating `medical_parent_reports`,
-- and include all sections inside the immutable approved `snapshot` (used by staff view & PDF).
--
-- Depends on: 20261202172000_medical_publish_preconditions.sql
-- Does NOT modify existing published cards or unrelated tables (`trips`, `profiles`).

begin;

alter table public.medical_conditions
  add column if not exists risk_determination_source text null,
  add column if not exists exposure_modes text null,
  add column if not exists past_events_background text null,
  add column if not exists prevention_and_equipment text null,
  add column if not exists symptom_instructions text null,
  add column if not exists symptom_instructions_origin text null,
  add column if not exists completion_basis text null,
  add column if not exists updated_by uuid null references auth.users(id) on delete set null,
  add column if not exists updated_at timestamptz null;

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

  -- Include all structured document sections per sensitivity inside the immutable approved snapshot
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'condition_kind', c.condition_kind,
        'description_raw', c.description_raw,
        'triggers_raw', c.triggers_raw,
        'life_threatening', c.life_threatening,
        'risk_determination_source', c.risk_determination_source,
        'exposure_modes', c.exposure_modes,
        'past_events_background', c.past_events_background,
        'prevention_and_equipment', c.prevention_and_equipment,
        'equipment_needed', c.equipment_needed,
        'brings_own_equipment', c.brings_own_equipment,
        'symptom_instructions', c.symptom_instructions,
        'symptom_instructions_origin', c.symptom_instructions_origin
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

commit;
