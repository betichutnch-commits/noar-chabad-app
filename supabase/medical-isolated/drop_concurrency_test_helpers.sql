-- Run after completing E2E concurrency verification to remove test-only helpers.
-- Safe and idempotent; touches only the 3 `medical_test_*` helper functions.

begin;

drop function if exists public.medical_test_concurrent_flag_mutation(uuid, text, text, integer);
drop function if exists public.medical_test_hold_lock_and_mutate(uuid, text, text, integer);
drop function if exists public.medical_test_is_youth_row_locked(uuid);
drop function if exists public.medical_test_count_internal_tx_flags();

notify pgrst, 'reload schema';

commit;
