begin;

-- Provisional Forklift (31 items) and Loader/Excavator/Dump truck (14 items) templates.
-- Duplicate uploads (second Loader photo and duplicate S-Lon road sheet) are intentionally not re-seeded.
-- Templates remain demo_only = true and inactive until an operator runs private.install_equipment_demos().

alter table public.checklist_templates
  add column answer_style text not null default 'ok_defect_na'
    check (answer_style in ('ok_defect_na', 'good_bad_na', 'yes_no_na')),
  add column meter_type text not null default 'km'
    check (meter_type in ('km', 'hours', 'none'));

alter table public.checklist_items
  add column invert_polarity boolean not null default false,
  add column review_note text
    check (review_note is null or length(btrim(review_note)) <= 500);

alter table public.inspections
  add column shift text not null default 'day'
    check (shift in ('day', 'night')),
  add column meter_hours numeric(10, 1)
    check (meter_hours is null or (meter_hours >= 0 and meter_hours <= 9999999.9)),
  add column fuel_level smallint
    check (fuel_level is null or fuel_level between 0 and 4),
  add column technician_name text
    check (technician_name is null or length(btrim(technician_name)) between 1 and 120);

-- Asset-type-specific active template mapping preserves vehicles.category ('road' | 'trailer' | 'equipment')
-- while letting forklift and loader carry distinct checklists. Trailers and other stay gated.
create table public.asset_type_templates (
  asset_type public.asset_type primary key,
  template_id uuid not null references public.checklist_templates(id) on delete restrict
);
alter table public.asset_type_templates enable row level security;
revoke all on table public.asset_type_templates from public, anon, authenticated;
grant select on public.asset_type_templates to authenticated;

create policy asset_type_template_read on public.asset_type_templates for select to authenticated
  using (exists (select 1 from public.checklist_templates t where t.id = template_id));

create function private.guard_asset_template() returns trigger language plpgsql set search_path = '' as $$
declare expected_category text;
begin
  expected_category := case
    when new.asset_type in ('tipper', 'prime_mover', 'truck') then 'road'
    else new.asset_type::text
  end;
  perform 1 from public.checklist_templates
    where id = new.template_id
      and category = expected_category
      and published_at is not null
      and (not demo_only or private.demo_enabled())
    for share;
  if not found then raise exception 'invalid asset template' using errcode = '23514'; end if;
  return new;
end $$;

create trigger check_asset_template_pointer before insert or update on public.asset_type_templates
  for each row execute function private.guard_asset_template();

-- Allow inspections for any active asset with a published template bound to its asset_type or category.
create or replace function private.eligible(
  p_actor uuid,
  p_vehicle uuid,
  p_site uuid,
  p_template uuid
)
returns public.vehicles language plpgsql set search_path = '' as $$
declare
  v public.vehicles%rowtype;
  today date := private.colombo_today();
begin
  select x.* into v
  from public.vehicles x
  join public.sites s on s.id = x.site_id
  join public.assignments a on a.vehicle_id = x.id
  where x.id = p_vehicle
    and (p_site is null or x.site_id = p_site)
    and x.active
    and s.active
    and a.supervisor_id = p_actor
    and a.cancelled_at is null
    and today >= greatest(s.active_from, x.active_from, a.valid_from)
    and today <= least(
      coalesce(x.active_until, 'infinity'),
      coalesce(s.active_until, 'infinity'),
      coalesce(a.valid_until, 'infinity')
    )
    and (
      exists (
        select 1 from public.asset_type_templates att
        join public.checklist_templates t on t.id = att.template_id
        where att.asset_type = x.asset_type
          and t.published_at is not null
          and (not t.demo_only or private.demo_enabled())
      )
      or exists (
        select 1 from public.category_templates c
        join public.checklist_templates t on t.id = c.template_id
        where c.category = x.category
          and t.published_at is not null
          and (not t.demo_only or private.demo_enabled())
      )
    )
  for share of x, s, a;
  if not found then raise exception 'not assigned' using errcode = '42501'; end if;

  if p_template is not null and not exists (
    select 1 from public.checklist_templates t
    where t.id = p_template
      and t.published_at is not null
      and t.demo_only
      and (
        t.category = v.category
        or (v.asset_type in ('forklift', 'loader') and t.category = v.asset_type::text)
      )
  ) then
    raise exception 'invalid template' using errcode = 'P0422';
  end if;
  return v;
end $$;

-- Resolve asset_type_templates first, then fall back to category_templates (road).
create or replace function public.create_draft(p_actor uuid, p_session uuid, p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target uuid := (p_body->>'clientDraftId')::uuid;
  vehicle uuid := (p_body->>'vehicleId')::uuid;
  v public.vehicles%rowtype;
  i public.inspections%rowtype;
  tid uuid;
begin
  perform private.inspection_actor(p_actor, p_session, '{supervisor}');
  perform pg_advisory_xact_lock(hashtextextended(target::text, 0));
  if exists (select 1 from public.inspections where id = target) then
    i := private.owned_draft(p_actor, target);
    if i.vehicle_id <> vehicle then raise exception 'key conflict' using errcode = 'PT409'; end if;
  else
    v := private.eligible(p_actor, vehicle, null, null);
    if exists (
      select 1 from public.inspections
      where vehicle_id = vehicle and slot = 'daily'
        and inspection_date = private.colombo_today() and state = 'submitted'
    ) then
      raise exception 'already inspected' using errcode = 'P0408';
    end if;
    select t.id into tid
    from public.asset_type_templates att
    join public.checklist_templates t on t.id = att.template_id
    where att.asset_type = v.asset_type and t.published_at is not null and t.demo_only
    for share of att;
    if not found then
      select t.id into tid
      from public.category_templates c
      join public.checklist_templates t on t.id = c.template_id
      where c.category = v.category and t.published_at is not null and t.demo_only
      for share of c;
    end if;
    if not found then raise exception 'no local checklist' using errcode = 'P0422'; end if;
    insert into public.inspections(
      id, vehicle_id, site_id, supervisor_id, template_id, inspection_date,
      vehicle_registration_snapshot, vehicle_fleet_code_snapshot,
      site_name_snapshot, supervisor_name_snapshot
    ) values (
      target, v.id, v.site_id, p_actor, tid, private.colombo_today(),
      coalesce(v.registration, v.serial_no, v.fleet_code), v.fleet_code,
      (select name from public.sites where id = v.site_id),
      (select display_name from public.profiles where id = p_actor)
    ) returning * into i;
  end if;
  return jsonb_build_object('id', i.id, 'templateId', i.template_id, 'draftVersion', i.draft_version);
end $$;

-- Persist optional equipment header fields (shift, meterHours, fuelLevel, technicianName).
create or replace function public.save_draft(p_actor uuid, p_session uuid, p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  i public.inspections%rowtype;
  h jsonb := p_body->'header';
  a jsonb := p_body->'answers';
  driver uuid := (h->>'driverId')::uuid;
  driver_label text;
  prev jsonb;
  reply jsonb;
  expected int := (p_body->>'expectedVersion')::int;
  op text := 'save:' || expected;
  keyed jsonb := p_body || jsonb_build_object('idempotencyKey', p_body->>'id');
  shift_val text;
  hours_val numeric(10, 1);
  fuel_val smallint;
  tech_val text;
begin
  perform private.inspection_actor(p_actor, p_session, '{supervisor}');
  i := private.owned_draft(p_actor, (p_body->>'id')::uuid);
  if i.state <> 'draft' then raise exception 'already submitted' using errcode = 'P0408'; end if;
  prev := private.replay(p_actor, op, keyed);
  if prev is not null and i.draft_version = expected + 1 then return prev; end if;
  if i.draft_version is distinct from expected then raise exception 'stale' using errcode = 'PT409'; end if;
  if driver is not null then driver_label := private.driver_name(i.site_id, driver); end if;

  shift_val := coalesce(nullif(h->>'shift', ''), 'day');
  if shift_val not in ('day', 'night') then
    raise exception 'invalid shift' using errcode = 'P0422';
  end if;
  if h ? 'meterHours' and h->>'meterHours' is not null then
    hours_val := (h->>'meterHours')::numeric(10, 1);
    if hours_val < 0 or hours_val > 9999999.9 then
      raise exception 'invalid meter hours' using errcode = 'P0422';
    end if;
  end if;
  if h ? 'fuelLevel' and h->>'fuelLevel' is not null then
    fuel_val := (h->>'fuelLevel')::smallint;
    if fuel_val < 0 or fuel_val > 4 then
      raise exception 'invalid fuel level' using errcode = 'P0422';
    end if;
  end if;
  tech_val := nullif(btrim(h->>'technicianName'), '');
  if tech_val is not null and length(tech_val) > 120 then
    raise exception 'invalid technician name' using errcode = 'P0422';
  end if;

  if jsonb_typeof(h) is distinct from 'object' or jsonb_typeof(a) is distinct from 'array'
    or jsonb_array_length(a) > 100 or jsonb_typeof(h->'attested') is distinct from 'boolean'
    or exists (
      select 1 from jsonb_array_elements(a) x
      left join public.checklist_items k
        on k.template_id = i.template_id and k.id = (x->>'itemId')::uuid
      where k.id is null or (not k.allow_na and x->>'answer' = 'na')
    )
    or jsonb_array_length(a) <> (
      select count(distinct (x->>'itemId')::uuid) from jsonb_array_elements(a) x
    ) then
    raise exception 'invalid responses' using errcode = 'P0422';
  end if;

  delete from public.inspection_responses where inspection_id = i.id;
  insert into public.inspection_responses(inspection_id, template_id, item_id, answer, remarks)
    select i.id, i.template_id, (x->>'itemId')::uuid, (x->>'answer')::public.answer_value, x->>'remarks'
    from jsonb_array_elements(a) x;

  update public.inspections set
    driver_id = driver,
    driver_name_snapshot = driver_label,
    mileage_km = (h->>'mileageKm')::int,
    shift = shift_val,
    meter_hours = hours_val,
    fuel_level = fuel_val,
    technician_name = tech_val,
    additional_remarks = h->>'additionalRemarks',
    attested = (h->>'attested')::boolean,
    updated_at = clock_timestamp(),
    draft_version = draft_version + 1
  where id = i.id returning * into i;

  reply := jsonb_build_object('id', i.id, 'draftVersion', i.draft_version, 'updatedAt', i.updated_at);
  update private.request_keys set result = reply
    where actor_id = p_actor and operation = op and idempotency_key = i.id;
  return reply;
end $$;

-- Idempotent operator-only installer for provisional Forklift and Loader checklists.
-- Never executed automatically by migrations. Zero client/service privileges.
create function private.install_equipment_demos() returns void language plpgsql set search_path = '' as $$
declare tid uuid;
begin
  insert into private.local_demo values (true) on conflict do nothing;

  if not exists (
    select 1 from public.checklist_templates where code = 'demo-forklift' and version = 1
  ) then
    insert into public.checklist_templates(code, version, category, title, answer_style, meter_type, demo_only)
      values ('demo-forklift', 1, 'forklift', 'Forklift daily checklist', 'good_bad_na', 'hours', true)
      returning id into tid;

    insert into public.checklist_items(
      template_id, item_code, section, label_en, label_si, invert_polarity, review_note, sort_order
    ) values
      (tid, 'acc.forks_clamps', 'Accessories & Hydraulics', 'Forks, backrest & clamps condition', 'ෆෝක්ලිෆ්ට් පසු අන්ද සහ කැලර්ප් හි තත්වය', false, 'Verify wording', 1),
      (tid, 'acc.mast_chain', 'Accessories & Hydraulics', 'Mast chain', 'මාස්ට් චේන්', false, null, 2),
      (tid, 'acc.mast_bearing', 'Accessories & Hydraulics', 'Mast bearing', 'මාස්ට් බෙයාරින්', false, null, 3),
      (tid, 'acc.mast_pulley', 'Accessories & Hydraulics', 'Mast pulley', 'මාස්ට් පුලි', false, null, 4),
      (tid, 'acc.mast_hose', 'Accessories & Hydraulics', 'Mast hose', 'මාස්ට් හෝස්', false, null, 5),
      (tid, 'acc.hydraulic_lines', 'Accessories & Hydraulics', 'All hydraulic lines (hydraulic leaks)', 'සියළුම හයිඩ්‍රොලික් ලයින් (හයිඩ්‍රොලික් ලීක්)', false, null, 6),
      (tid, 'acc.main_pressure_hose', 'Accessories & Hydraulics', 'Main pressure hose', 'මේන් ප්‍රෙශර් හෝස්', false, null, 7),
      (tid, 'acc.overhead_guard', 'Accessories & Hydraulics', 'Overhead guard (ROP)', 'ඉහල ආවරනය (ROP)', false, null, 8),
      (tid, 'acc.underbody_leaks', 'Accessories & Hydraulics', 'Leaks (oil and water under vehicle)', 'ලීක් (වාහනය යට ඔයිල් සහ වතුර)', false, null, 9),
      (tid, 'elec.battery', 'Electrical System', 'Battery condition', 'බැටරියේ තත්වය', false, null, 10),
      (tid, 'elec.horn', 'Electrical System', 'Horn', 'නලාව', false, null, 11),
      (tid, 'elec.reverse_horn', 'Electrical System', 'Reverse horn', 'පසුපස නලාව', false, null, 12),
      (tid, 'elec.head_light', 'Electrical System', 'Head light', 'හෙඩ් ලයිට්', false, null, 13),
      (tid, 'elec.back_light', 'Electrical System', 'Back light', 'බැක් ලයිට්', false, null, 14),
      (tid, 'elec.brake_light', 'Electrical System', 'Brake light', 'බ්‍රේක් ලයිට්', false, null, 15),
      (tid, 'elec.signal_light', 'Electrical System', 'Signal light', 'සිග්නල් ලයිට්', false, null, 16),
      (tid, 'elec.beacon_light', 'Electrical System', 'Beacon light', 'බීකන් ලයිට්', false, null, 17),
      (tid, 'elec.gauges', 'Electrical System', 'Gauges', 'මාපන යන්ත්‍ර (Gauge)', false, null, 18),
      (tid, 'elec.cooling_fan', 'Electrical System', 'Cooling fan', 'කූලින් ෆෑන් එක', false, null, 19),
      (tid, 'ops.foot_brake', 'Operating System', 'Foot brake condition', 'ෆුට් බ්‍රේක් තත්වය', false, null, 20),
      (tid, 'ops.park_brake', 'Operating System', 'Park brake condition', 'පාර්ක් බ්‍රේක් තත්වය', false, null, 21),
      (tid, 'ops.hydraulic_levers', 'Operating System', 'Hydraulic control levers', 'හයිඩ්‍රොලික් පාලන ලීවර', false, null, 22),
      (tid, 'ops.steering', 'Operating System', 'Steering system', 'ස්ටියරින් පද්ධතිය', false, null, 23),
      (tid, 'ops.tyres', 'Operating System', 'Front / rear tyres condition', 'ඉදිරිපස/ පසුපස ටයර්වල තත්වය', false, null, 24),
      (tid, 'ops.rims_nuts', 'Operating System', 'Rims and wheel nuts condition', 'රිම් සහ ඇණ වල තත්වය', false, null, 25),
      (tid, 'ops.engine_oil', 'Operating System', 'Engine oil level', 'එන්ජින් ඔයිල් මට්ටම', false, null, 26),
      (tid, 'ops.radiator_water', 'Operating System', 'Radiator water level', 'රේඩියේටර් වතුර මට්ටම', false, null, 27),
      (tid, 'ops.fan_belt', 'Operating System', 'Fan belt', 'ෆෑන් බෙල්ට් එක', false, null, 28),
      (tid, 'maint.exterior_clean', 'Cleaning and Maintenance', 'Exterior cleanliness', 'පිටත පිරිසිදුබව', false, null, 29),
      (tid, 'maint.air_cleaner', 'Cleaning and Maintenance', 'Air cleaner', 'එයාර් ක්ලීනර්', false, null, 30),
      (tid, 'maint.grease_nipples', 'Cleaning and Maintenance', 'Grease nipples check', 'ග්‍රීස් නිපල් පරීක්ෂා කිරීම', false, null, 31);

    update public.checklist_templates set published_at = clock_timestamp() where id = tid;
    insert into public.asset_type_templates(asset_type, template_id)
      values ('forklift', tid) on conflict (asset_type) do update set template_id = excluded.template_id;
    insert into public.audit_logs(action, entity_type, entity_id)
      values ('template.demo.install', 'template', tid);
  end if;

  if not exists (
    select 1 from public.checklist_templates where code = 'demo-loader' and version = 1
  ) then
    insert into public.checklist_templates(code, version, category, title, answer_style, meter_type, demo_only)
      values ('demo-loader', 1, 'loader', 'Loader / Excavator / Dump truck checklist', 'yes_no_na', 'hours', true)
      returning id into tid;

    insert into public.checklist_items(
      template_id, item_code, section, label_en, label_si, invert_polarity, review_note, sort_order
    ) values
      (tid, 'eq.operator_trained', 'Heavy Equipment Safety', 'Is the machine operator trained?', 'යන්ත්‍ර ක්‍රියාකරු පුහුණුව ලබා තිබේද', false, null, 1),
      (tid, 'eq.seat_belt', 'Heavy Equipment Safety', 'Seat condition (seat belt)', 'ආසනයේ තත්වය (ආසන පටි)', false, null, 2),
      (tid, 'eq.tyres', 'Heavy Equipment Safety', 'Tyre condition is good', 'ටයර් තත්වය හොඳයි', false, null, 3),
      (tid, 'eq.hand_brake', 'Heavy Equipment Safety', 'Hand brake works', 'හෑන්ඩ් බ්‍රේක් ක්‍රියා කරයි', false, null, 4),
      (tid, 'eq.emergency_stop', 'Heavy Equipment Safety', 'Emergency stop works (if fitted)', 'හදිසි නැවතුම ක්‍රියාකාරීද (තිබේනම්)', false, null, 5),
      (tid, 'eq.general_condition', 'Heavy Equipment Safety', 'General condition is good', 'සාමාන්‍ය තත්වය හොඳින් තිබේද', false, null, 6),
      (tid, 'eq.warning_signals', 'Heavy Equipment Safety', 'Warning signals work', 'අවධානම් සංඥා ක්‍රියා කරයිද', false, null, 7),
      (tid, 'eq.no_leaks', 'Heavy Equipment Safety', 'No oil or water leaks', 'ඔයිල් හෝ ජල කාන්දු නොතිබේද', false, null, 8),
      (tid, 'eq.unusual_noises', 'Heavy Equipment Safety', 'Are there any unusual noises?', 'අමුතු ශබ්ද තිබේද', true, 'Defect if Yes', 9),
      (tid, 'eq.side_mirrors', 'Heavy Equipment Safety', 'Side mirrors', 'පැති කණ්ණාඩි', false, null, 10),
      (tid, 'eq.lights', 'Heavy Equipment Safety', 'Lights work', 'ලයිට් ක්‍රියා කරයි', false, null, 11),
      (tid, 'eq.brake_lights', 'Heavy Equipment Safety', 'Brake lights present', 'බ්‍රේක් ලයිට් තිබේද', false, null, 12),
      (tid, 'eq.rear_door', 'Heavy Equipment Safety', 'Rear door closes properly', 'පසුපස දොර හොඳින් වැසේද', false, null, 13),
      (tid, 'eq.safety_kit', 'Heavy Equipment Safety', 'First aid box, warning triangle & fire extinguisher (if required)', 'ප්‍රථමාධාර පෙට්ටිය වාහන ත්‍රිකෝණය ගිනි නිවනය (අවශ්‍ය නම්)', false, null, 14);

    update public.checklist_templates set published_at = clock_timestamp() where id = tid;
    insert into public.asset_type_templates(asset_type, template_id)
      values ('loader', tid) on conflict (asset_type) do update set template_id = excluded.template_id;
    insert into public.audit_logs(action, entity_type, entity_id)
      values ('template.demo.install', 'template', tid);
  end if;
end $$;

revoke all on function private.guard_asset_template(),
  private.eligible(uuid, uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function private.install_equipment_demos()
  from public, anon, authenticated, service_role;
revoke all on function public.create_draft(uuid, uuid, jsonb),
  public.save_draft(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_draft(uuid, uuid, jsonb),
  public.save_draft(uuid, uuid, jsonb)
  to service_role;

commit;
