-- Fix PL/pgSQL parameter/column ambiguity for `branch_key` in medical_actor_has_capability.
-- Additive/surgical: replaces only this function with the exact same signature.

create or replace function public.medical_actor_has_capability(
  actor_id uuid,
  needed text,
  dept text default null,
  branch_key text default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  ok boolean := false;
  v_branch_key text := medical_actor_has_capability.branch_key;
begin
  if actor_id is null or needed is null then
    return false;
  end if;

  select exists (
    select 1
    from public.medical_user_grants g
    where g.user_id = actor_id
      and g.capability = needed
      and (
        g.scope_type = 'all'
        or (
          g.scope_type = 'department'
          and public.medical_normalize_department_key(g.department)
            = public.medical_normalize_department_key(dept)
        )
        or (
          g.scope_type = 'branch'
          and public.medical_normalize_department_key(g.department)
            = public.medical_normalize_department_key(dept)
          and g.branch_key is not null
          and v_branch_key is not null
          and g.branch_key = v_branch_key
        )
      )
  ) into ok;

  return ok;
end;
$$;
