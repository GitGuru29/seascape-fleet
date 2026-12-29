begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(20);

create function pg_temp.key(n int) returns uuid language sql immutable as $$
  select ('70000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;

do $$ begin perform private.install_road_demo(); end $$;
insert into auth.users(id) select pg_temp.key(n) from generate_series(1, 4) n;
insert into auth.sessions(id, user_id, created_at, updated_at)
  select pg_temp.key(100 + n), pg_temp.key(n), now(), now() from generate_series(1, 4) n;
insert into public.profiles(id, role, display_name, must_change_password)
  select pg_temp.key(n), r::public.app_role, 'Asset user ' || n, false
  from (values (1,'supervisor'),(2,'junior'),(3,'senior'),(4,'admin')) a(n, r);
insert into public.sites(id, name, active_from) values
  (pg_temp.key(10), 'Synthetic Galle', private.colombo_today() - 5),
  (pg_temp.key(11), 'Synthetic Kurunegala', private.colombo_today() - 5);

-- Admin-only lock: senior, junior and supervisor are ALL denied fleet writes.
select throws_ok(
  $$select public.staff_context(pg_temp.key(3), pg_temp.key(103), 'fleet-mutate')$$,
  '42501', null, 'Senior executive denied fleet-mutate context'
);
select throws_ok(
  $$select public.fleet_mutate(pg_temp.key(3), pg_temp.key(103), jsonb_build_object(
    'action', 'create', 'entity', 'sites', 'idempotencyKey', pg_temp.key(200),
    'data', jsonb_build_object('name', 'Blocked', 'active', true, 'activeFrom', private.colombo_today(), 'activeUntil', null)
  ))$$,
  '42501', null, 'Senior executive denied fleet_mutate'
);
select throws_ok(
  $$select public.fleet_mutate(pg_temp.key(2), pg_temp.key(102), jsonb_build_object(
    'action', 'create', 'entity', 'sites', 'idempotencyKey', pg_temp.key(201),
    'data', jsonb_build_object('name', 'Blocked J', 'active', true, 'activeFrom', private.colombo_today(), 'activeUntil', null)
  ))$$,
  '42501', null, 'Junior executive denied fleet_mutate'
);
select is(
  public.staff_context(pg_temp.key(4), pg_temp.key(104), 'fleet-mutate')->>'role',
  'admin',
  'Admin allowed fleet-mutate context'
);

-- Admin registers all 6 synthetic asset types (zero real plate/serial numbers).
select is(
  (public.fleet_mutate(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'action', 'create', 'entity', 'vehicles', 'idempotencyKey', pg_temp.key(210),
    'data', jsonb_build_object(
      'siteId', pg_temp.key(10), 'registration', 'syn-tip-01', 'fleetCode', 'syn-t-01',
      'yearOfManufacture', 2019, 'assetType', 'tipper', 'identifierStatus', 'verified',
      'active', true, 'activeFrom', private.colombo_today(), 'activeUntil', null
    )
  )))->>'version',
  '1',
  'Admin creates tipper with fleet code and YOM'
);
select is(
  (select category from public.vehicles where fleet_code = 'SYN-T-01'),
  'road',
  'Tipper derives road category server-side'
);
select is(
  (select year_of_manufacture::int from public.vehicles where fleet_code = 'SYN-T-01'),
  2019,
  'Year of manufacture stored accurately'
);
select throws_ok(
  $$select public.fleet_mutate(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'action', 'create', 'entity', 'vehicles', 'idempotencyKey', pg_temp.key(211),
    'data', jsonb_build_object(
      'siteId', pg_temp.key(10), 'registration', 'SYN-TIP-02', 'fleetCode', 'SYN-T-01',
      'assetType', 'tipper', 'identifierStatus', 'verified',
      'active', true, 'activeFrom', private.colombo_today(), 'activeUntil', null
    )
  ))$$,
  '23505', null, 'Duplicate fleet code rejected'
);
select is(
  (public.fleet_mutate(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'action', 'create', 'entity', 'vehicles', 'idempotencyKey', pg_temp.key(212),
    'data', jsonb_build_object(
      'siteId', pg_temp.key(10), 'registration', null, 'fleetCode', 'SYN-F-01',
      'serialNo', 'SER-0001', 'yearOfManufacture', 2025, 'assetType', 'forklift',
      'identifierStatus', 'serial_only', 'active', true,
      'activeFrom', private.colombo_today(), 'activeUntil', null
    )
  )))->>'version',
  '1',
  'Admin creates serial-only forklift without road plate'
);
select is(
  (select category from public.vehicles where fleet_code = 'SYN-F-01'),
  'equipment',
  'Forklift derives equipment category server-side'
);
select is(
  (public.fleet_mutate(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'action', 'create', 'entity', 'vehicles', 'idempotencyKey', pg_temp.key(213),
    'data', jsonb_build_object(
      'siteId', pg_temp.key(10), 'registration', null, 'fleetCode', 'SYN-H-01',
      'yearOfManufacture', 2026, 'assetType', 'truck', 'identifierStatus', 'pending_plate',
      'active', true, 'activeFrom', private.colombo_today(), 'activeUntil', null
    )
  )))->>'version',
  '1',
  'Admin creates pending-plate truck identified by fleet code'
);
select is(
  (public.fleet_mutate(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'action', 'create', 'entity', 'vehicles', 'idempotencyKey', pg_temp.key(214),
    'data', jsonb_build_object(
      'siteId', pg_temp.key(11), 'registration', 'SYN-TRL-01', 'fleetCode', 'SYN-TR-01',
      'yearOfManufacture', 2012, 'assetType', 'trailer', 'identifierStatus', 'verified',
      'active', true, 'activeFrom', private.colombo_today(), 'activeUntil', null
    )
  )))->>'version',
  '1',
  'Admin creates trailer'
);
select is(
  (select category from public.vehicles where fleet_code = 'SYN-TR-01'),
  'trailer',
  'Trailer derives trailer category server-side'
);
select throws_ok(
  $$select public.fleet_mutate(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'action', 'create', 'entity', 'vehicles', 'idempotencyKey', pg_temp.key(215),
    'data', jsonb_build_object(
      'siteId', pg_temp.key(10), 'registration', null, 'fleetCode', 'SYN-BAD',
      'assetType', 'truck', 'identifierStatus', 'verified',
      'active', true, 'activeFrom', private.colombo_today(), 'activeUntil', null
    )
  ))$$,
  'P0422', null, 'Verified status requires plate number'
);

-- Assign tipper and forklift/trailer, verifying non-road assets stay blocked from road drafts.
insert into public.assignments(vehicle_id, supervisor_id, valid_from)
  select id, pg_temp.key(1), private.colombo_today()
  from public.vehicles where fleet_code in ('SYN-T-01', 'SYN-F-01', 'SYN-TR-01');
select is(
  public.create_draft(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
    'action', 'create', 'clientDraftId', pg_temp.key(300),
    'vehicleId', (select id from public.vehicles where fleet_code = 'SYN-T-01')
  ))->>'draftVersion',
  '1',
  'Road tipper allows provisional draft creation'
);
select is(
  (select vehicle_fleet_code_snapshot from public.inspections where id = pg_temp.key(300)),
  'SYN-T-01',
  'Draft snapshots fleet code'
);
select throws_ok(
  $$select public.create_draft(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
    'action', 'create', 'clientDraftId', pg_temp.key(301),
    'vehicleId', (select id from public.vehicles where fleet_code = 'SYN-F-01')
  ))$$,
  '42501', null, 'Forklift blocked from provisional road checklist'
);
select throws_ok(
  $$select public.create_draft(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
    'action', 'create', 'clientDraftId', pg_temp.key(302),
    'vehicleId', (select id from public.vehicles where fleet_code = 'SYN-TR-01')
  ))$$,
  '42501', null, 'Trailer blocked from provisional road checklist'
);

-- Deactivation guard prevents taking an assigned vehicle offline silently.
select throws_ok(
  $$select public.fleet_mutate(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'action', 'update', 'entity', 'vehicles', 'idempotencyKey', pg_temp.key(216),
    'id', (select id from public.vehicles where fleet_code = 'SYN-T-01'),
    'version', 1,
    'data', jsonb_build_object(
      'siteId', pg_temp.key(10), 'registration', 'SYN-TIP-01', 'fleetCode', 'SYN-T-01',
      'assetType', 'tipper', 'identifierStatus', 'verified',
      'active', false, 'activeFrom', private.colombo_today(), 'activeUntil', null
    )
  ))$$,
  'P0409', null, 'Cannot mark assigned vehicle inactive before closing assignments'
);
select throws_ok(
  $$select public.fleet_mutate(pg_temp.key(4), pg_temp.key(104), jsonb_build_object(
    'action', 'create', 'entity', 'vehicles', 'idempotencyKey', pg_temp.key(217),
    'data', jsonb_build_object(
      'siteId', pg_temp.key(10), 'registration', 'SYN-OLD-01', 'fleetCode', 'SYN-O-01',
      'yearOfManufacture', 1800, 'assetType', 'truck', 'identifierStatus', 'verified',
      'active', true, 'activeFrom', private.colombo_today(), 'activeUntil', null
    )
  ))$$,
  '23514', null, 'Invalid year of manufacture rejected by check constraint'
);

select * from finish();
rollback;
