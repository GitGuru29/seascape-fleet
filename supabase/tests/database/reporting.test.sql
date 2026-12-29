begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(42);

create function pg_temp.key(n int) returns uuid language sql immutable as $$
  select ('60000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;

do $$ begin perform private.install_road_demo(); end $$;
insert into private.integration_mode values ('mock') on conflict (mode) do nothing;
insert into auth.users(id) select pg_temp.key(n) from generate_series(1, 5) n;
insert into auth.sessions(id, user_id, created_at, updated_at)
  select pg_temp.key(100 + n), pg_temp.key(n), now(), now() from generate_series(1, 5) n;
insert into public.profiles(id, role, display_name, must_change_password)
  select pg_temp.key(n), r::public.app_role, 'Report user ' || n, false
  from (values (1,'supervisor'),(2,'junior'),(3,'senior'),(4,'admin'),(5,'junior')) a(n, r);
insert into public.sites(id, name, active_from) values
  (pg_temp.key(10), 'Report site A', private.colombo_today() - 5),
  (pg_temp.key(11), 'Report site B', private.colombo_today() - 5);
insert into public.site_memberships values
  (pg_temp.key(2), pg_temp.key(10)),
  (pg_temp.key(5), pg_temp.key(11));
insert into public.vehicles(id, site_id, category, registration, active_from) values
  (pg_temp.key(20), pg_temp.key(10), 'road', 'RPT-A1', private.colombo_today() - 5),
  (pg_temp.key(21), pg_temp.key(10), 'road', 'RPT-A2', private.colombo_today() - 5),
  (pg_temp.key(22), pg_temp.key(11), 'road', 'RPT-B1', private.colombo_today() - 5);
insert into public.drivers(id, site_id, employee_code, display_name, active_from) values
  (pg_temp.key(30), pg_temp.key(10), 'RPT-D1', 'Driver A', private.colombo_today() - 5),
  (pg_temp.key(31), pg_temp.key(11), 'RPT-D2', 'Driver B', private.colombo_today() - 5);
insert into public.assignments(vehicle_id, supervisor_id, valid_from) values
  (pg_temp.key(20), pg_temp.key(1), private.colombo_today() - 5),
  (pg_temp.key(22), pg_temp.key(1), private.colombo_today() - 5);

select ok(not has_function_privilege('authenticated', 'public.executive_overview(uuid,uuid,jsonb)', 'execute'), 'No direct overview RPC');
select ok(not has_function_privilege('authenticated', 'public.report_export(uuid,uuid,jsonb)', 'execute'), 'No direct export RPC');
select ok(not has_function_privilege('authenticated', 'public.audit_feed(uuid,uuid,jsonb)', 'execute'), 'No direct audit RPC');
select ok(not has_function_privilege('authenticated', 'public.integration_health_read(uuid,uuid)', 'execute'), 'No direct health RPC');
select ok(not has_function_privilege('authenticated', 'public.requeue_sync_job(uuid,uuid,jsonb)', 'execute'), 'No direct requeue RPC');
select ok(not has_table_privilege('authenticated', 'public.schedule_days', 'select'), 'No direct schedule table read');

-- Unconfigured schedule returns submitted count only without inventing compliance.
select is(
  (public.executive_overview(pg_temp.key(3), pg_temp.key(103), jsonb_build_object(
    'dateFrom', private.colombo_today(), 'dateTo', private.colombo_today()
  )))->>'scheduleConfigured',
  'false',
  'T23 unconfigured schedule reports false'
);
select throws_ok(
  $$select public.executive_overview(pg_temp.key(1), pg_temp.key(101), '{}'::jsonb)$$,
  '42501', null, 'Supervisor denied executive overview'
);
select throws_ok(
  $$select public.executive_overview(pg_temp.key(2), pg_temp.key(102), jsonb_build_object('siteId', pg_temp.key(11)))$$,
  '42501', null, 'T05 junior A denied site B overview'
);

-- T23: Historical snapshot from yesterday stays intact after vehicle transfer today.
insert into public.schedule_days(schedule_date, site_id, day_type, note, captured_by)
  values (private.colombo_today() - 1, pg_temp.key(10), 'operating', null, pg_temp.key(4));
insert into public.daily_schedule_snapshots(schedule_date, site_id, vehicle_id, vehicle_registration_snapshot, site_name_snapshot, expected, exempt_reason, captured_by) values
  (private.colombo_today() - 1, pg_temp.key(10), pg_temp.key(20), 'RPT-A1', 'Report site A', true, null, pg_temp.key(4)),
  (private.colombo_today() - 1, pg_temp.key(10), pg_temp.key(21), 'RPT-A2', 'Report site A', false, 'Planned service', pg_temp.key(4));
select throws_ok(
  $$update public.schedule_days set day_type = 'holiday', note = 'Rewrite' where schedule_date = private.colombo_today() - 1$$,
  '23514', null, 'T23 past schedule day cannot be modified'
);
select throws_ok(
  $$delete from public.daily_schedule_snapshots where schedule_date = private.colombo_today() - 1$$,
  '23514', null, 'T23 past snapshot cannot be deleted'
);

-- Move RPT-A1 to site B today and capture today's operating schedule + weekend at site B.
update public.vehicles set site_id = pg_temp.key(11) where id = pg_temp.key(20);
select is(
  public.capture_schedule_day(pg_temp.key(3), pg_temp.key(103), jsonb_build_object(
    'scheduleDate', private.colombo_today(), 'siteId', pg_temp.key(10), 'dayType', 'operating',
    'note', null, 'exemptions', jsonb_build_array(), 'idempotencyKey', pg_temp.key(200)
  ))->>'expectedCount',
  '1',
  'T23 today site A expects only remaining vehicle RPT-A2'
);
select is(
  public.capture_schedule_day(pg_temp.key(3), pg_temp.key(103), jsonb_build_object(
    'scheduleDate', private.colombo_today(), 'siteId', pg_temp.key(11), 'dayType', 'holiday',
    'note', 'Public holiday', 'exemptions', jsonb_build_array(), 'idempotencyKey', pg_temp.key(201)
  ))->>'expectedCount',
  '0',
  'T23 holiday expects zero vehicles'
);
select throws_ok(
  $$select public.capture_schedule_day(pg_temp.key(2), pg_temp.key(102), jsonb_build_object(
    'scheduleDate', private.colombo_today(), 'siteId', pg_temp.key(10), 'dayType', 'weekend',
    'note', 'Closed', 'idempotencyKey', pg_temp.key(202)
  ))$$,
  '42501', null, 'Junior cannot capture schedule'
);
select throws_ok(
  $$select public.capture_schedule_day(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'scheduleDate', private.colombo_today() - 1, 'siteId', pg_temp.key(10), 'dayType', 'holiday',
    'note', 'Backdate', 'idempotencyKey', pg_temp.key(203)
  ))$$,
  'P0422', null, 'T23 cannot backdate schedule capture'
);
select is(
  (public.executive_overview(pg_temp.key(2), pg_temp.key(102), jsonb_build_object(
    'dateFrom', private.colombo_today() - 1, 'dateTo', private.colombo_today() - 1
  )))->>'expected',
  '1',
  'T23 yesterday site A still shows original snapshot count'
);
select is(
  (public.executive_overview(pg_temp.key(2), pg_temp.key(102), jsonb_build_object(
    'dateFrom', private.colombo_today() - 1, 'dateTo', private.colombo_today() - 1
  )))->>'exempt',
  '1',
  'T23 yesterday exemption preserved'
);
select is(
  (public.executive_overview(pg_temp.key(3), pg_temp.key(103), jsonb_build_object(
    'dateFrom', private.colombo_today(), 'dateTo', private.colombo_today()
  )))->>'scheduleConfigured',
  'true',
  'T23 both active sites configured for today'
);
select is(
  (public.executive_overview(pg_temp.key(3), pg_temp.key(103), jsonb_build_object(
    'dateFrom', private.colombo_today(), 'dateTo', private.colombo_today()
  )))->>'missing',
  '1',
  'T23 uninspected expected vehicle counted once'
);

-- Move RPT-A1 back to site A and create a submitted inspection with formula text.
update public.vehicles set site_id = pg_temp.key(10) where id = pg_temp.key(20);
do $$
begin
  perform public.create_draft(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
    'action', 'create', 'vehicleId', pg_temp.key(20), 'clientDraftId', pg_temp.key(40)));
  perform public.save_draft(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
    'id', pg_temp.key(40), 'expectedVersion', 1,
    'header', jsonb_build_object('driverId', pg_temp.key(30), 'mileageKm', 100, 'attested', true,
      'additionalRemarks', '=HYPERLINK("http://evil.invalid")'),
    'answers', (select jsonb_agg(jsonb_build_object('itemId', k.id,
      'answer', case when k.sort_order = 1 then 'defect' else 'ok' end,
      'remarks', case when k.sort_order = 1 then '  +cmd|calc' else '' end) order by k.sort_order)
      from public.checklist_items k join public.inspections i on i.template_id = k.template_id where i.id = pg_temp.key(40))));
  perform public.finalize_inspection(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
    'draftId', pg_temp.key(40), 'expectedVersion', 2));
end $$;

select is(
  (public.executive_overview(pg_temp.key(2), pg_temp.key(102), jsonb_build_object(
    'dateFrom', private.colombo_today(), 'dateTo', private.colombo_today()
  )))->>'submitted',
  '1',
  'T23 submitted count reflects site A submission'
);
select is(
  (public.executive_overview(pg_temp.key(2), pg_temp.key(102), jsonb_build_object(
    'dateFrom', private.colombo_today(), 'dateTo', private.colombo_today()
  )))->>'completed',
  '0',
  'T23 unscheduled vehicle submission does not falsely complete RPT-A2'
);
select throws_ok(
  $$select public.report_export(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
    'dateFrom', private.colombo_today(), 'dateTo', private.colombo_today()))$$,
  '42501', null, 'T24 supervisor denied CSV export'
);
select throws_ok(
  $$select public.report_export(pg_temp.key(5), pg_temp.key(105), jsonb_build_object(
    'dateFrom', private.colombo_today(), 'dateTo', private.colombo_today(), 'siteId', pg_temp.key(10)))$$,
  '42501', null, 'T24 junior B denied site A export'
);
select is(
  (public.report_export(pg_temp.key(5), pg_temp.key(105), jsonb_build_object(
    'dateFrom', private.colombo_today(), 'dateTo', private.colombo_today())))->>'rowCount',
  '0',
  'T24 junior B export sees zero site A inspections'
);
select is(
  (public.report_export(pg_temp.key(2), pg_temp.key(102), jsonb_build_object(
    'dateFrom', private.colombo_today(), 'dateTo', private.colombo_today())))->>'rowCount',
  '1',
  'T24 junior A export includes site A submission'
);
select ok(
  exists(select 1 from public.audit_logs where action = 'report.export' and actor_id = pg_temp.key(2)),
  'T25 export logged in audit trail'
);
select throws_ok(
  $$select public.report_export(pg_temp.key(3), pg_temp.key(103), jsonb_build_object(
    'dateFrom', private.colombo_today() - 100, 'dateTo', private.colombo_today()))$$,
  'P0422', null, 'T24 unbounded export span rejected'
);

-- T25: Audit sanitization and admin-only access.
insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata) values (
  pg_temp.key(4), 'account.test', 'profile', pg_temp.key(1),
  jsonb_build_object('password', 'should-hide', 'nested', jsonb_build_object('refresh_token', 'abc', 'note', 'ok'), 'email', 'staff@example.invalid', 'leak', 'sb_secret_12345')
);
select throws_ok(
  $$select public.audit_feed(pg_temp.key(3), pg_temp.key(103), '{}'::jsonb)$$,
  '42501', null, 'T25 senior denied full audit feed'
);
select ok(
  (public.audit_feed(pg_temp.key(4), pg_temp.key(104), '{"action":"account.test"}'::jsonb))::text not like '%should-hide%',
  'T25 password value redacted'
);
select ok(
  (public.audit_feed(pg_temp.key(4), pg_temp.key(104), '{"action":"account.test"}'::jsonb))::text not like '%sb_secret_%',
  'T25 secret token pattern redacted'
);
select ok(
  (public.audit_feed(pg_temp.key(4), pg_temp.key(104), '{"action":"account.test"}'::jsonb))::text not like '%staff@example.invalid%',
  'T25 email redacted from audit metadata'
);
select is(
  (public.audit_feed(pg_temp.key(4), pg_temp.key(104), '{"action":"account.test"}'::jsonb))->'entries'->0->'metadata'->'nested'->>'refresh_token',
  '[redacted]',
  'T25 nested refresh token key redacted'
);

-- T35: Integration health roles, no secret leaks, admin-only retry.
insert into private.workbooks(workbook_period, spreadsheet_id) values ('2026', 'private-sheet-id-secret');
update public.sync_jobs set state = 'dead', attempts = 8, last_error = 'PROVIDER_503' where inspection_id = pg_temp.key(40);
select throws_ok(
  $$select public.integration_health_read(pg_temp.key(2), pg_temp.key(102))$$,
  '42501', null, 'T35 junior denied integration health'
);
select is(
  (public.integration_health_read(pg_temp.key(3), pg_temp.key(103)))->>'canRetry',
  'false',
  'T35 senior receives read-only health summary'
);
select is(
  jsonb_array_length((public.integration_health_read(pg_temp.key(3), pg_temp.key(103)))->'jobs'),
  0,
  'T35 senior does not receive raw job entries'
);
select ok(
  (public.integration_health_read(pg_temp.key(4), pg_temp.key(104)))::text not like '%private-sheet-id-secret%',
  'T35 workbook ID never exposed'
);
select is(
  (public.integration_health_read(pg_temp.key(4), pg_temp.key(104)))->'queue'->>'dead',
  '1',
  'T35 admin sees dead job count'
);
select throws_ok(
  $$select public.requeue_sync_job(pg_temp.key(3), pg_temp.key(103), jsonb_build_object(
    'jobId', (select id from public.sync_jobs where inspection_id = pg_temp.key(40)),
    'idempotencyKey', pg_temp.key(210)))$$,
  '42501', null, 'T35 senior denied sync job retry'
);
select is(
  public.requeue_sync_job(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'jobId', (select id from public.sync_jobs where inspection_id = pg_temp.key(40)),
    'idempotencyKey', pg_temp.key(211)))->>'state',
  'retry',
  'T35 admin requeues dead job'
);
select ok(
  exists(select 1 from public.audit_logs where action = 'mirror.requeue' and actor_id = pg_temp.key(4)),
  'T25 requeue logged in audit trail'
);
select is(
  public.requeue_sync_job(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'jobId', (select id from public.sync_jobs where inspection_id = pg_temp.key(40)),
    'idempotencyKey', pg_temp.key(211)))->>'replayed',
  'true',
  'T35 requeue idempotency key replays safely'
);
update public.sync_jobs set state = 'done', completed_at = now() where inspection_id = pg_temp.key(40);
select throws_ok(
  $$select public.requeue_sync_job(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'jobId', (select id from public.sync_jobs where inspection_id = pg_temp.key(40)),
    'idempotencyKey', pg_temp.key(212)))$$,
  'PT409', null, 'T35 completed job cannot be requeued'
);

select * from finish();
rollback;
