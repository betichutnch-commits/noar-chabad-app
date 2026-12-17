-- Minimal profiles bootstrap for an EMPTY Supabase project used only for medical-module testing.
-- NOT a full org schema dump. Do not apply to organization production.
--
-- Why: medical migrations reference auth.users / storage only, but the Next.js shell
-- (login profile upsert, occasional dashboard redirects) expects public.profiles.
-- Trip migrations in this repo ALTER profiles and DO NOT CREATE it — they cannot
-- be applied to a blank database from this repository alone.

begin;

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text null,
  department text null,
  is_tech_admin boolean not null default false,
  status text not null default 'pending',
  is_approved boolean not null default false,
  hq_roles text[] not null default '{}'::text[],
  official_name text null,
  last_name text null,
  identity_number text null,
  birth_date text null,
  phone text null,
  email text null,
  full_name text null,
  avatar_url text null,
  start_year text null,
  zip_code text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
for select to authenticated
using (auth.uid() = id);

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
for insert to authenticated
with check (auth.uid() = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
for update to authenticated
using (auth.uid() = id)
with check (auth.uid() = id);

-- Optional helper used by some trip policies if accidentally loaded later.
create or replace function public.is_manager_actor(actor_id uuid)
returns boolean
language sql
stable
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = actor_id
      and (
        coalesce(p.role, '') in ('admin', 'safety_admin', 'dept_staff')
        or coalesce(p.is_tech_admin, false) = true
      )
  );
$$;

commit;
