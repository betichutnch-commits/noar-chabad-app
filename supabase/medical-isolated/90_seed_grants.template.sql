-- Template: insert explicit medical grants for SYNTHETIC test users only.
-- Replace the UUIDs after creating Auth users (Dashboard or seed script).
-- Never paste production user ids or real PHI here.

-- Example departments/branches are fictional demo labels.
-- intake / approve / view_full_case / view_staff_card / manage_grants

begin;

-- :intake_user_id  — full import + case work for department "בת מלך"
-- :card_user_id    — staff card only for branch "סניף בדיקה א"
-- :admin_user_id   — manage_grants (cannot grant self — enforced by RLS)

-- Prefer: npm run medical:isolated:seed-users (creates users + grants).
-- If inserting manually, replace the placeholder UUIDs with real Auth user ids first.

-- Intake (department scope)
insert into public.medical_user_grants (
  user_id, capability, scope_type, department, branch_raw, branch_key, granted_by
) values
  ('00000000-0000-4000-8000-000000000001', 'intake', 'department', 'בת מלך', null, null, null),
  ('00000000-0000-4000-8000-000000000001', 'view_full_case', 'department', 'בת מלך', null, null, null),
  ('00000000-0000-4000-8000-000000000001', 'approve', 'department', 'בת מלך', null, null, null);

-- Card-only (branch scope) — must NOT see parent report source via RLS
insert into public.medical_user_grants (
  user_id, capability, scope_type, department, branch_raw, branch_key, granted_by
) values
  (
    '00000000-0000-4000-8000-000000000002',
    'view_staff_card',
    'branch',
    'בת מלך',
    'סניף בדיקה א',
    public.medical_normalize_branch_key('סניף בדיקה א'),
    null
  );

-- Grants admin (all) — for managing others' grants only
insert into public.medical_user_grants (
  user_id, capability, scope_type, department, branch_raw, branch_key, granted_by
) values
  ('00000000-0000-4000-8000-000000000003', 'manage_grants', 'all', null, null, null, null);

commit;
