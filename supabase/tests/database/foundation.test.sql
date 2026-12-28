begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

-- Fixtures have no passwords or identities for signing in. Roll back every row.
insert into auth.users (id) select ('10000000-0000-4000-8000-00000000000' || n)::uuid
  from generate_series(1,6) n;
insert into public.profiles (id, display_name, role, active, must_change_password)
  select ('10000000-0000-4000-8000-00000000000' || n)::uuid,
    'Test role ' || n, kind::public.app_role, n <> 6, false
  from (values (1,'supervisor'),(2,'supervisor'),(3,'junior'),(4,'senior'),
    (5,'admin'),(6,'supervisor')) roles(n,kind);
insert into public.sites (id, name) values
  ('20000000-0000-4000-8000-000000000001','Test depot A'),
  ('20000000-0000-4000-8000-000000000002','Test depot B');
insert into public.site_memberships (profile_id, site_id) values
  ('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001');
insert into public.vehicles (id, registration, category, site_id) values
  ('30000000-0000-4000-8000-000000000001','TEST-A','road','20000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000002','TEST-B','road','20000000-0000-4000-8000-000000000002'),
  ('30000000-0000-4000-8000-000000000003','TEST-C','road','20000000-0000-4000-8000-000000000001');
insert into public.drivers (employee_code, display_name, site_id)
  select 'DRIVER-' || right(id::text,1), 'Test driver ' || right(id::text,1), id from public.sites
  where name in ('Test depot A','Test depot B');
insert into public.assignments (vehicle_id, supervisor_id, valid_from) values
  ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',current_date),
  ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',current_date);

select is((select count(*)::int from public.vehicles v
  where registration in ('TEST-A','TEST-B','TEST-C') and not exists
    (select from public.assignments a where a.vehicle_id=v.id)), 1, 'One test vehicle is unassigned');
select throws_ok($$insert into public.vehicles (registration,category,site_id)
  values ('TEST-A','road','20000000-0000-4000-8000-000000000001')$$,
  '23505',null,'Duplicate registration rejected');
select throws_ok($$insert into public.assignments (vehicle_id,supervisor_id,valid_from,valid_until)
  values ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002',
    current_date,current_date-1)$$, '23514',null,'Negative assignment interval rejected');

select is((select count(*)::int from pg_class c join pg_namespace s on c.relnamespace=s.oid
  where s.nspname in ('public','private') and c.relkind='r' and c.relrowsecurity
  and c.relname in ('profiles','sites','site_memberships','vehicles','drivers','assignments',
    'checklist_templates','category_templates','checklist_items','inspections','inspection_responses',
    'inspection_photos','defects','defect_events','inspection_corrections','audit_logs','sync_jobs',
    'sheet_rows','sheet_counters','workbooks','request_keys')),21,'All application tables have RLS');
select ok(not has_table_privilege('authenticated','private.request_keys','select'),'Internal tables are private');
select ok(not has_table_privilege('authenticated','public.inspection_photos','select'),
    'No direct evidence metadata');
select ok(not has_table_privilege('authenticated','public.audit_logs','select'),'No direct audit');
select ok(not has_table_privilege('authenticated','public.sync_jobs','select'),'No direct job access');

-- Run each statement as the test subject, then return to the pgTAP runner.
-- These checks do not depend on client EXECUTE grants on extension functions.
create function pg_temp.client_result(client_role name, statement_text text)
returns text language plpgsql security invoker as $$
declare outcome text := 'allowed';
begin
  execute format('set local role %I', client_role);
  begin
    execute statement_text;
  exception when others then
    outcome := sqlstate;
  end;
  reset role;
  return outcome;
end;
$$;
select is(pg_temp.client_result('anon','select * from public.vehicles'),
  '42501','Anonymous read denied');
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(pg_temp.client_result('authenticated','select * from public.vehicles'),
  'allowed','RLS-protected select available');
select is(pg_temp.client_result('authenticated',$$update public.profiles set role='admin'$$),
  '42501','Self promotion denied');
select is(pg_temp.client_result('authenticated','delete from public.vehicles'),
  '42501','Direct vehicle writes denied');
select * from finish();
rollback;
