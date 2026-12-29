begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(17);

create function pg_temp.key(n int) returns uuid language sql immutable as $$
  select ('90000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;

do $$
begin
  perform private.install_road_demo();
  perform private.install_equipment_demos();
  perform private.install_equipment_demos(); -- idempotent second call
end $$;

insert into auth.users(id) select pg_temp.key(n) from generate_series(1, 2) n;
insert into auth.sessions(id, user_id, created_at, updated_at)
  select pg_temp.key(100 + n), pg_temp.key(n), now(), now() from generate_series(1, 2) n;
insert into public.profiles(id, role, display_name, must_change_password) values
  (pg_temp.key(1), 'supervisor', 'Eq Sup', false),
  (pg_temp.key(2), 'admin', 'Eq Admin', false);
insert into public.sites(id, name, active_from) values
  (pg_temp.key(10), 'Synthetic Plant', private.colombo_today() - 5);
insert into public.drivers(id, employee_code, display_name, site_id, active_from) values
  (pg_temp.key(15), 'EQ-DRV-01', 'Eq Driver', pg_temp.key(10), private.colombo_today() - 5);
insert into public.vehicles(
  id, registration, fleet_code, serial_no, asset_type, identifier_status, category, site_id, active_from
) values
  (pg_temp.key(21), null, 'SYN-F-91', 'SER-9101', 'forklift', 'serial_only', 'equipment', pg_temp.key(10), private.colombo_today() - 5),
  (pg_temp.key(22), 'SYN-LD-92', 'SYN-L-92', null, 'loader', 'verified', 'equipment', pg_temp.key(10), private.colombo_today() - 5),
  (pg_temp.key(23), 'SYN-TR-93', 'SYN-TR-93', null, 'trailer', 'verified', 'trailer', pg_temp.key(10), private.colombo_today() - 5),
  (pg_temp.key(24), 'SYN-OT-94', 'SYN-OT-94', null, 'other', 'verified', 'equipment', pg_temp.key(10), private.colombo_today() - 5);
insert into public.assignments(vehicle_id, supervisor_id, valid_from)
  select id, pg_temp.key(1), private.colombo_today()
  from public.vehicles where id in (pg_temp.key(21), pg_temp.key(22), pg_temp.key(23), pg_temp.key(24));

-- Template counts, idempotency, answer styles and inverted polarity.
select is(
  (select count(*)::int from public.checklist_items i join public.checklist_templates t on t.id = i.template_id where t.code = 'demo-forklift'),
  31,
  'Forklift template contains all 31 items'
);
select is(
  (select count(*)::int from public.checklist_items i join public.checklist_templates t on t.id = i.template_id where t.code = 'demo-loader'),
  14,
  'Loader template contains all 14 items'
);
select is(
  (select count(*)::int from public.checklist_templates where code in ('demo-forklift', 'demo-loader')),
  2,
  'Idempotent install_equipment_demos creates no duplicates'
);
select is(
  (select answer_style from public.checklist_templates where code = 'demo-forklift'),
  'good_bad_na',
  'Forklift uses good_bad_na style'
);
select is(
  (select meter_type from public.checklist_templates where code = 'demo-forklift'),
  'hours',
  'Forklift tracks hour meter'
);
select is(
  (select answer_style from public.checklist_templates where code = 'demo-loader'),
  'yes_no_na',
  'Loader uses yes_no_na style'
);
select is(
  (select array_agg(item_code) from public.checklist_items i join public.checklist_templates t on t.id = i.template_id where t.code = 'demo-loader' and i.invert_polarity),
  array['eq.unusual_noises'],
  'Only Loader unusual noises item has inverted polarity'
);
select ok(
  not has_function_privilege('authenticated', 'private.install_equipment_demos()', 'execute'),
  'install_equipment_demos revoked from authenticated'
);

-- Forklift and Loader drafts resolve cleanly; Trailer and Other remain blocked.
select is(
  (select t.code from public.checklist_templates t
    where t.id = (public.create_draft(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
      'action', 'create', 'clientDraftId', pg_temp.key(301), 'vehicleId', pg_temp.key(21)
    ))->>'templateId')::uuid),
  'demo-forklift',
  'Forklift draft receives demo-forklift template'
);
select is(
  (select t.code from public.checklist_templates t
    where t.id = (public.create_draft(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
      'action', 'create', 'clientDraftId', pg_temp.key(302), 'vehicleId', pg_temp.key(22)
    ))->>'templateId')::uuid),
  'demo-loader',
  'Loader draft receives demo-loader template'
);
select throws_ok(
  $$select public.create_draft(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
    'action', 'create', 'clientDraftId', pg_temp.key(303), 'vehicleId', pg_temp.key(23)
  ))$$,
  '42501', null, 'Trailer remains blocked pending blank checklist'
);
select throws_ok(
  $$select public.create_draft(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
    'action', 'create', 'clientDraftId', pg_temp.key(304), 'vehicleId', pg_temp.key(24)
  ))$$,
  '42501', null, 'Other equipment remains blocked pending blank checklist'
);

-- Equipment headers persist cleanly in save_draft and reject invalid fuel/shift values.
select is(
  (public.save_draft(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
    'id', pg_temp.key(301), 'expectedVersion', 1,
    'header', jsonb_build_object(
      'driverId', pg_temp.key(15), 'mileageKm', null, 'additionalRemarks', 'Shift check',
      'attested', false, 'shift', 'night', 'meterHours', 1250.5, 'fuelLevel', 2,
      'technicianName', 'Tech A'
    ),
    'answers', '[]'::jsonb
  )))->>'draftVersion',
  '2',
  'save_draft accepts forklift shift, meterHours, fuelLevel and technicianName'
);
select is(
  (select shift || '|' || meter_hours::text || '|' || fuel_level::text || '|' || technician_name
    from public.inspections where id = pg_temp.key(301)),
  'night|1250.5|2|Tech A',
  'Equipment header fields stored accurately'
);
select throws_ok(
  $$select public.save_draft(pg_temp.key(1), pg_temp.key(101), jsonb_build_object(
    'id', pg_temp.key(301), 'expectedVersion', 2,
    'header', jsonb_build_object(
      'driverId', pg_temp.key(15), 'mileageKm', null, 'additionalRemarks', '',
      'attested', false, 'fuelLevel', 9
    ),
    'answers', '[]'::jsonb
  ))$$,
  'P0422', null, 'Invalid fuel level rejected'
);

-- Client cannot mutate asset_type_templates directly.
select ok(
  not has_table_privilege('authenticated', 'public.asset_type_templates', 'insert'),
  'authenticated cannot insert into asset_type_templates'
);
select throws_ok(
  $$insert into public.asset_type_templates(asset_type, template_id)
    values ('trailer', (select id from public.checklist_templates where code = 'demo-loader' limit 1))$$,
  '23514', null, 'Trigger blocks mismatched asset_type_templates category'
);

select * from finish();
rollback;
