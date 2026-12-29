begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(17);

create function pg_temp.uid(n int) returns uuid language sql immutable as $$
  select ('80000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;

insert into auth.users(id, email) values
  (pg_temp.uid(1), 'admin-dual@example.invalid'),
  (pg_temp.uid(2), 'sup-dual@example.invalid'),
  (pg_temp.uid(3), 'emp.only@auth.seascape.invalid'),
  (pg_temp.uid(4), 'inactive-dual@example.invalid'),
  (pg_temp.uid(5), 'locked-dual@example.invalid'),
  (pg_temp.uid(6), 'reserved-dual@example.invalid');

insert into auth.sessions(id, user_id, created_at, updated_at)
  select pg_temp.uid(100 + n), pg_temp.uid(n), now(), now() from generate_series(1, 5) n;

insert into public.profiles(id, role, display_name, employee_code, active, must_change_password, credential_lock) values
  (pg_temp.uid(1), 'admin', 'Dual Admin', 'ADM-DUAL', true, false, null),
  (pg_temp.uid(2), 'supervisor', 'Dual Sup', 'EMP-001', true, false, null),
  (pg_temp.uid(3), 'supervisor', 'Code Only Sup', 'EMP-002', true, true, null),
  (pg_temp.uid(4), 'supervisor', 'Inactive Sup', 'EMP-003', false, false, null),
  (pg_temp.uid(5), 'supervisor', 'Locked Sup', 'EMP-004', true, false, now());

-- Check constraints and uniqueness on profiles.employee_code.
select throws_ok(
  $$update public.profiles set employee_code = 'lower' where id = pg_temp.uid(2)$$,
  '23514', null, 'lowercase employee_code rejected'
);
select throws_ok(
  $$update public.profiles set employee_code = 'BAD@ID' where id = pg_temp.uid(2)$$,
  '23514', null, 'employee_code with @ rejected'
);
select throws_ok(
  $$update public.profiles set employee_code = 'EMP-001' where id = pg_temp.uid(3)$$,
  '23505', null, 'duplicate employee_code rejected'
);

-- Privilege boundaries.
select ok(
  not has_function_privilege('authenticated', 'public.resolve_employee_login(text,text)', 'execute'),
  'authenticated cannot execute resolve_employee_login'
);
select ok(
  not has_function_privilege('anon', 'public.resolve_employee_login(text,text)', 'execute'),
  'anon cannot execute resolve_employee_login'
);

create function pg_temp.read_own_code(n int) returns text
language plpgsql security invoker as $$
declare
  target uuid := pg_temp.uid(n);
  sid uuid := pg_temp.uid(100 + n);
  result text;
begin
  perform set_config('request.jwt.claims', jsonb_build_object(
    'role', 'authenticated', 'sub', target, 'session_id', sid)::text, true);
  set local role authenticated;
  select employee_code into result from public.profiles where id = target;
  reset role;
  return result;
end $$;

select is(pg_temp.read_own_code(2), 'EMP-001', 'authenticated user can read own employee_code');

-- Resolver behavior.
select is(
  public.resolve_employee_login('emp-001', 'client-hash-0001')->>'email',
  'sup-dual@example.invalid',
  'resolve_employee_login normalizes case and returns email for active unlocked user'
);
select is(
  public.resolve_employee_login('EMP-002', 'client-hash-0002')->>'email',
  'emp.only@auth.seascape.invalid',
  'resolve_employee_login resolves code-only pending account'
);
select is(
  public.resolve_employee_login('EMP-003', 'client-hash-0003')->>'email',
  null,
  'resolve_employee_login returns null for inactive profile'
);
select is(
  public.resolve_employee_login('EMP-004', 'client-hash-0004')->>'email',
  null,
  'resolve_employee_login returns null for credential-locked profile'
);
select is(
  public.resolve_employee_login('UNKNOWN-99', 'client-hash-0005')->>'email',
  null,
  'resolve_employee_login returns null for unknown code'
);

-- Pre-auth rate limit (> 8 attempts/minute per employee code).
do $$
begin
  for i in 1..8 loop
    perform public.resolve_employee_login('EMP-RATE', 'client-rate-' || lpad(i::text, 4, '0'));
  end loop;
end $$;
select throws_ok(
  $$select public.resolve_employee_login('EMP-RATE', 'client-rate-0009')$$,
  'P0429', null, 'resolve_employee_login enforces per-code rate limit'
);

-- begin_provision duplicate check and admin_change_scope create/update guards.
select throws_ok(
  $$select public.begin_provision(pg_temp.uid(1), pg_temp.uid(101), jsonb_build_object(
    'action', 'create', 'role', 'supervisor', 'scope', '[]'::jsonb,
    'displayName', 'Dup Sup', 'employeeCode', 'EMP-001',
    'idempotencyKey', pg_temp.uid(90), 'emailDigest', 'dup'
  ))$$,
  '23505', null, 'begin_provision rejects duplicate employeeCode before Auth creation'
);

select is(
  public.begin_provision(pg_temp.uid(1), pg_temp.uid(101), jsonb_build_object(
    'action', 'create', 'role', 'supervisor', 'scope', '[]'::jsonb,
    'displayName', 'New Sup', 'employeeCode', 'EMP-006',
    'idempotencyKey', pg_temp.uid(91), 'emailDigest', 'new'
  ))->>'reserved',
  'true',
  'begin_provision reserves unique employeeCode'
);

select is(
  public.admin_change_scope(pg_temp.uid(1), pg_temp.uid(101), jsonb_build_object(
    'action', 'create', 'role', 'supervisor', 'scope', '[]'::jsonb,
    'displayName', 'New Sup', 'employeeCode', 'EMP-006',
    'idempotencyKey', pg_temp.uid(91), 'emailDigest', 'new', 'userId', pg_temp.uid(6)
  ))->>'id',
  pg_temp.uid(6)::text,
  'admin_change_scope stores employee_code on create'
);

select throws_ok(
  $$select public.admin_change_scope(pg_temp.uid(1), pg_temp.uid(101), jsonb_build_object(
    'action', 'change-role', 'userId', pg_temp.uid(3), 'version', 1,
    'role', 'supervisor', 'scope', '[]'::jsonb, 'employeeCode', null,
    'idempotencyKey', pg_temp.uid(92)
  ))$$,
  'P0422', null, 'admin_change_scope blocks clearing employeeCode on email-less account'
);

select is(
  (select employee_code from public.profiles where id = pg_temp.uid(6)),
  'EMP-006',
  'created profile carries normalized employee_code'
);

select * from finish();
rollback;
