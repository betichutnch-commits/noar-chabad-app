-- Parent medical form invitations (phase 1).
-- Random time-limited revocable tokens. Store only token hash (never raw token).
-- Session binding: draft/medical answers are readable only with matching httpOnly session.
-- Link alone must not re-read saved medical answers or expose private document URLs.
-- Submit is claimed per invite+youth+session; source reports stay immutable.

create table if not exists public.medical_parent_invites (
  id uuid primary key default gen_random_uuid(),
  youth_id uuid not null references public.youth_participants(id) on delete cascade,
  token_hash text not null unique,
  -- Hash of browser session secret (httpOnly cookie). Null until first open in a session.
  session_binding_hash text null,
  status text not null default 'created'
    check (status in (
      'created',
      'opened',
      'draft',
      'submitted',
      'needs_completion',
      'cancelled',
      'expired'
    )),
  expires_at timestamptz not null,
  created_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  opened_at timestamptz null,
  draft_saved_at timestamptz null,
  submitted_at timestamptz null,
  cancelled_at timestamptz null,
  -- Soft claim to prevent double-submit races (cleared or superseded on finalize).
  processing_at timestamptz null,
  draft_payload jsonb not null default '{}'::jsonb,
  submitted_report_id uuid null references public.medical_parent_reports(id) on delete set null,
  source_label text not null default 'parent_form',
  staff_note text null,
  message_body text null
);

create index if not exists medical_parent_invites_youth_idx
  on public.medical_parent_invites (youth_id, created_at desc);

create index if not exists medical_parent_invites_status_idx
  on public.medical_parent_invites (status, expires_at);

create table if not exists public.medical_parent_invite_events (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null references public.medical_parent_invites(id) on delete cascade,
  event_type text not null,
  -- Never store raw tokens, medical answers, or secrets here.
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists medical_parent_invite_events_invite_idx
  on public.medical_parent_invite_events (invite_id, created_at desc);

alter table public.medical_parent_invites enable row level security;
alter table public.medical_parent_invite_events enable row level security;

drop policy if exists medical_parent_invites_staff on public.medical_parent_invites;
create policy medical_parent_invites_staff on public.medical_parent_invites
  for all
  using (public.medical_can_view_full_case(auth.uid(), youth_id))
  with check (public.medical_can_view_full_case(auth.uid(), youth_id));

drop policy if exists medical_parent_invite_events_staff on public.medical_parent_invite_events;
create policy medical_parent_invite_events_staff on public.medical_parent_invite_events
  for all
  using (
    exists (
      select 1 from public.medical_parent_invites i
      where i.id = invite_id and public.medical_can_view_full_case(auth.uid(), i.youth_id)
    )
  )
  with check (
    exists (
      select 1 from public.medical_parent_invites i
      where i.id = invite_id and public.medical_can_view_full_case(auth.uid(), i.youth_id)
    )
  );

-- Parents never get direct table access; APIs use service role after token+session checks.

-- Claim invite for submit (same invite+youth+session only). Returns claimed row or null.
create or replace function public.medical_parent_invite_claim_submit(
  p_invite_id uuid,
  p_youth_id uuid,
  p_session_hash text
)
returns public.medical_parent_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.medical_parent_invites;
begin
  if p_session_hash is null or length(btrim(p_session_hash)) < 32 then
    return null;
  end if;

  update public.medical_parent_invites i
  set processing_at = now()
  where i.id = p_invite_id
    and i.youth_id = p_youth_id
    and i.session_binding_hash = p_session_hash
    and i.status in ('created', 'opened', 'draft')
    and i.submitted_report_id is null
    and i.expires_at > now()
    and (
      i.processing_at is null
      or i.processing_at < now() - interval '2 minutes'
    )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.medical_parent_invite_claim_submit(uuid, uuid, text) from public;
grant execute on function public.medical_parent_invite_claim_submit(uuid, uuid, text) to service_role;

comment on table public.medical_parent_invites is
  'Parent form invitations. token_hash only in DB; session_binding_hash gates draft re-read.';
