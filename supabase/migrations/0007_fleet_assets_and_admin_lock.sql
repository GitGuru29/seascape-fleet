begin;

-- Phase 7 prep (owner policy decision 2026-12-29):
-- 1. Fleet registration and mutations are locked strictly to Administrator only.
--    Senior executives retain read-only fleet visibility and executive reporting.
-- 2. Support the real multi-type fleet structure (tippers, prime movers, trailers,
--    trucks, forklifts, loaders) with fleet code, serial number, year of manufacture,
--    identifier status and optional plate number (without committing real fleet records).
create type public.asset_type as enum (
  'tipper',
  'prime_mover',
  'trailer',
  'truck',
  'forklift',
  'loader',
  'other'
);

create function private.category_for_asset_type(p_type public.asset_type)
returns text language sql immutable set search_path = '' as $$
  select case p_type
    when 'trailer' then 'trailer'
    when 'forklift' then 'equipment'
    when 'loader' then 'equipment'
    when 'other' then 'equipment'
    else 'road'
  end;
$$;

alter table public.vehicles
  alter column registration drop not null,
  add column fleet_code text
    check (fleet_code is null or (fleet_code = upper(btrim(fleet_code)) and length(fleet_code) between 2 and 32)),
  add column serial_no text
    check (serial_no is null or (serial_no = btrim(serial_no) and length(serial_no) between 1 and 64)),
  add column year_of_manufacture smallint
    check (year_of_manufacture is null or year_of_manufacture between 1950 and 2100),
  add column asset_type public.asset_type not null default 'truck',
  add column identifier_status text not null default 'verified'
    check (identifier_status in ('verified', 'pending_plate', 'serial_only'));

alter table public.vehicles
  add constraint vehicles_has_identifier
    check (registration is not null or serial_no is not null or fleet_code is not null),
  add constraint vehicles_identifier_match
    check (
      (identifier_status = 'verified' and registration is not null)
      or (identifier_status = 'serial_only' and serial_no is not null)
      or (identifier_status = 'pending_plate' and fleet_code is not null)
    ),
  add constraint vehicles_category_valid
    check (category in ('road', 'trailer', 'equipment'));

drop index if exists public.vehicles_reg_uq;
create unique index vehicles_reg_uq
  on public.vehicles(registration) where registration is not null;
create unique index vehicles_fleet_code_uq
  on public.vehicles(fleet_code) where fleet_code is not null;
create unique index vehicles_serial_uq
  on public.vehicles(serial_no) where serial_no is not null;
create index vehicles_asset_type_idx
  on public.vehicles(asset_type, active, site_id);

alter table public.inspections
  add column vehicle_fleet_code_snapshot text;
alter table public.daily_schedule_snapshots
  add column vehicle_fleet_code_snapshot text;

-- Lock fleet-mutate strictly to Admin in staff_context.
create or replace function public.staff_context(p_actor uuid, p_session uuid, p_operation text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.app_role; n int;
begin
  r := private.require_actor(p_actor, p_session, p_operation = 'change-password');
  if p_operation not in ('admin-users', 'fleet-mutate', 'change-password')
    or (p_operation in ('admin-users', 'fleet-mutate') and r <> 'admin') then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if p_operation = 'change-password' then
    insert into private.staff_limits as lim(actor_id, started, calls, password_started, password_calls)
      values (p_actor, now(), 0, now(), 1)
      on conflict(actor_id) do update set
        password_started = case when lim.password_started is null or lim.password_started < now() - interval '1 minute' then now() else lim.password_started end,
        password_calls = case when lim.password_started is null or lim.password_started < now() - interval '1 minute' then 1 else lim.password_calls + 1 end
      returning password_calls into n;
    if n > 5 then raise exception 'rate limited' using errcode = 'P0429'; end if;
  else
    insert into private.staff_limits as lim(actor_id, started, calls)
      values (p_actor, now(), 1)
      on conflict(actor_id) do update set
        started = case when lim.started < now() - interval '1 minute' then now() else lim.started end,
        calls = case when lim.started < now() - interval '1 minute' then 1 else lim.calls + 1 end
      returning calls into n;
    if n > 40 then raise exception 'rate limited' using errcode = 'P0429'; end if;
  end if;
  return jsonb_build_object('role', r);
end $$;

-- Lock fleet_mutate strictly to Admin and support extended industrial asset fields.
-- Never hard-delete fleet records; preserve prior state in audit_logs.
create or replace function public.fleet_mutate(p_actor uuid, p_session uuid, p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  kind text := p_body->>'entity';
  cmd text := p_body->>'action';
  d jsonb := p_body->'data';
  target uuid := (p_body->>'id')::uuid;
  expected integer := (p_body->>'version')::int;
  prior jsonb;
  previous jsonb;
  enabled boolean := (d->>'active')::boolean;
  starts date := (d->>'activeFrom')::date;
  ends date := (d->>'activeUntil')::date;
  site uuid := (d->>'siteId')::uuid;
  v uuid := (d->>'vehicleId')::uuid;
  supervisor uuid := (d->>'supervisorId')::uuid;
  reg text;
  fcode text;
  sno text;
  yom smallint;
  atype public.asset_type;
  cat text;
  id_status text;
  revision integer;
  today date := private.colombo_today();
begin
  perform pg_advisory_xact_lock(190172, 2);
  if private.require_actor(p_actor, p_session) <> 'admin' then
    raise exception 'access denied' using errcode = '42501';
  end if;
  previous := private.replay(p_actor, 'fleet', p_body);
  if previous is not null then return previous; end if;
  if kind not in ('sites', 'vehicles', 'drivers', 'assignments')
     or cmd not in ('create', 'update', 'cancel') then
    raise exception 'invalid action' using errcode = 'P0422';
  end if;
  if cmd = 'create' then
    target := gen_random_uuid();
  else
    execute format('select to_jsonb(t) from public.%I t where id = $1 for update', kind)
      into prior using target;
    if prior is null or (prior->>'version')::integer is distinct from expected then
      raise exception 'stale version' using errcode = 'PT409';
    end if;
  end if;

  if cmd = 'cancel' then
    if kind <> 'assignments' then
      raise exception 'invalid action' using errcode = 'P0422';
    end if;
    update public.assignments set cancelled_at = clock_timestamp(), version = version + 1
      where id = target and cancelled_at is null and (valid_until is null or valid_until >= today)
      returning version into revision;
  elsif kind = 'assignments' then
    if cmd = 'create' then
      starts := (d->>'validFrom')::date;
      if starts < today then raise exception 'backdated assignment' using errcode = 'P0422'; end if;
    else
      starts := (prior->>'valid_from')::date;
      supervisor := (prior->>'supervisor_id')::uuid;
      v := (prior->>'vehicle_id')::uuid;
      if prior->>'cancelled_at' is not null or (prior->>'valid_until')::date < today then
        raise exception 'historical assignment' using errcode = 'P0422';
      end if;
    end if;
    ends := (d->>'validUntil')::date;
    if ends < greatest(starts, today) then
      raise exception 'invalid assignment dates' using errcode = 'P0422';
    end if;
    perform 1 from public.vehicles a join public.sites s on s.id = a.site_id
      where a.id = v and a.active and s.active and starts >= greatest(a.active_from, s.active_from)
        and (a.active_until is null or coalesce(ends, 'infinity'::date) <= a.active_until)
        and (s.active_until is null or coalesce(ends, 'infinity'::date) <= s.active_until)
      for share of a, s;
    if not found then raise exception 'invalid vehicle dates' using errcode = 'P0422'; end if;
    perform 1 from public.profiles
      where id = supervisor and role = 'supervisor' and active for share;
    if not found then raise exception 'invalid supervisor' using errcode = 'P0422'; end if;
    if exists (
      select 1 from public.assignments a where a.vehicle_id = v and a.id <> target
        and a.cancelled_at is null and daterange(a.valid_from, a.valid_until, '[]') && daterange(starts, ends, '[]')
    ) then
      raise exception 'overlapping assignment' using errcode = '23P01';
    end if;
    if cmd = 'create' then
      insert into public.assignments(id, vehicle_id, supervisor_id, valid_from, valid_until)
        values (target, v, supervisor, starts, ends) returning version into revision;
    else
      update public.assignments set valid_until = ends, version = version + 1
        where id = target returning version into revision;
    end if;
  else
    if kind in ('drivers', 'vehicles') then
      perform 1 from public.sites where id = site and (not enabled or active) for share;
      if not found then raise exception 'invalid site' using errcode = 'P0422'; end if;
    end if;
    if kind = 'sites' then
      if cmd = 'create' then
        insert into public.sites(id, name, active, active_from, active_until)
          values (target, d->>'name', enabled, starts, ends) returning version into revision;
      else
        update public.sites set name = d->>'name', active = enabled, active_from = starts,
          active_until = ends, version = version + 1 where id = target returning version into revision;
      end if;
    elsif kind = 'vehicles' then
      reg := nullif(upper(btrim(d->>'registration')), '');
      fcode := nullif(upper(btrim(d->>'fleetCode')), '');
      sno := nullif(btrim(d->>'serialNo'), '');
      if (d->>'yearOfManufacture') is not null and btrim(d->>'yearOfManufacture') <> '' then
        yom := (d->>'yearOfManufacture')::smallint;
      else
        yom := null;
      end if;
      atype := coalesce(nullif(d->>'assetType', ''), 'truck')::public.asset_type;
      cat := private.category_for_asset_type(atype);
      id_status := coalesce(nullif(d->>'identifierStatus', ''),
        case when reg is not null then 'verified'
             when sno is not null then 'serial_only'
             else 'pending_plate' end);

      if id_status not in ('verified', 'pending_plate', 'serial_only') then
        raise exception 'invalid identifier status' using errcode = 'P0422';
      end if;
      if (id_status = 'verified' and reg is null)
         or (id_status = 'serial_only' and sno is null)
         or (id_status = 'pending_plate' and fcode is null)
         or (reg is null and sno is null and fcode is null) then
        raise exception 'missing required identifier' using errcode = 'P0422';
      end if;

      if cmd = 'update' and exists (
        select 1 from public.assignments where vehicle_id = target and cancelled_at is null
          and (valid_until is null or valid_until >= today)
          and (not enabled or site <> (prior->>'site_id')::uuid or starts > valid_from
            or ends < coalesce(valid_until, 'infinity'::date)
            or (cat <> 'road' and (prior->>'category') = 'road'))
      ) then
        raise exception 'close assignments first' using errcode = 'P0409';
      end if;

      if cmd = 'create' then
        insert into public.vehicles(
          id, registration, fleet_code, serial_no, year_of_manufacture,
          asset_type, identifier_status, category, site_id, active, active_from, active_until
        ) values (
          target, reg, fcode, sno, yom, atype, id_status, cat, site, enabled, starts, ends
        ) returning version into revision;
      else
        update public.vehicles set
          registration = reg, fleet_code = fcode, serial_no = sno,
          year_of_manufacture = yom, asset_type = atype, identifier_status = id_status,
          category = cat, site_id = site, active = enabled, active_from = starts,
          active_until = ends, version = version + 1
          where id = target returning version into revision;
      end if;
    elsif kind = 'drivers' then
      if cmd = 'create' then
        insert into public.drivers(id, employee_code, display_name, site_id, active, active_from, active_until)
          values (target, d->>'employeeCode', d->>'displayName', site, enabled, starts, ends)
          returning version into revision;
      else
        update public.drivers set display_name = d->>'displayName', employee_code = d->>'employeeCode',
          site_id = site, active = enabled, active_from = starts, active_until = ends,
          version = version + 1 where id = target returning version into revision;
      end if;
    end if;
  end if;

  if revision is null then raise exception 'invalid change' using errcode = 'P0422'; end if;
  return private.record_write(p_actor, 'fleet', p_body, kind, target, revision,
    jsonb_build_object('before', prior, 'change', d));
end $$;

-- Capture fleet code snapshot on inspection drafts (still restricted to approved road category).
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
    if exists (select 1 from public.inspections where vehicle_id = vehicle and slot = 'daily'
        and inspection_date = private.colombo_today() and state = 'submitted') then
      raise exception 'already inspected' using errcode = 'P0408';
    end if;
    select t.id into tid from public.category_templates c join public.checklist_templates t
      on t.id = c.template_id where c.category = v.category and t.published_at is not null
      and t.demo_only for share of c;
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

-- Capture fleet code snapshot on daily schedule snapshots (nullable registration supported).
create or replace function public.capture_schedule_day(p_actor uuid, p_session uuid, p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  today date := private.colombo_today();
  d date := (p_body->>'scheduleDate')::date;
  site uuid := (p_body->>'siteId')::uuid;
  kind text := p_body->>'dayType';
  note_text text := nullif(btrim(p_body->>'note'), '');
  expected_ver int := (p_body->>'expectedVersion')::int;
  exemptions jsonb := coalesce(p_body->'exemptions', '[]'::jsonb);
  s public.sites%rowtype;
  prior public.schedule_days%rowtype;
  previous jsonb;
  reply jsonb;
  new_ver int;
  expected_cnt int := 0;
  exempt_cnt int := 0;
begin
  perform pg_advisory_xact_lock(190172, 6);
  perform private.inspection_actor(p_actor, p_session, '{admin,senior}');
  if d is null or d < today then
    raise exception 'backdated schedule' using errcode = 'P0422';
  end if;
  if kind not in ('operating', 'weekend', 'holiday', 'exempt')
     or (kind <> 'operating' and note_text is null)
     or jsonb_typeof(exemptions) <> 'array'
     or jsonb_array_length(exemptions) > 200 then
    raise exception 'invalid schedule' using errcode = 'P0422';
  end if;
  previous := private.replay(p_actor, 'schedule.capture', p_body);
  if previous is not null then return previous; end if;

  select * into s from public.sites where id = site for share;
  if not found or (kind = 'operating' and (not s.active or d < s.active_from
     or (s.active_until is not null and d > s.active_until))) then
    raise exception 'invalid site' using errcode = 'P0422';
  end if;

  select * into prior from public.schedule_days
    where schedule_date = d and site_id = site for update;
  if not found then
    if expected_ver is not null then
      raise exception 'stale schedule' using errcode = 'PT409';
    end if;
    insert into public.schedule_days(schedule_date, site_id, day_type, note, version, captured_by)
      values (d, site, kind, note_text, 1, p_actor)
      returning version into new_ver;
  else
    if expected_ver is distinct from prior.version then
      raise exception 'stale schedule' using errcode = 'PT409';
    end if;
    update public.schedule_days
      set day_type = kind, note = note_text, version = version + 1,
          captured_by = p_actor, captured_at = clock_timestamp()
      where schedule_date = d and site_id = site
      returning version into new_ver;
  end if;

  if jsonb_array_length(exemptions) > 0 then
    if jsonb_array_length(exemptions) <> (
      select count(distinct (x->>'vehicleId')::uuid)
      from jsonb_array_elements(exemptions) x
    ) then
      raise exception 'duplicate exemption' using errcode = 'P0422';
    end if;
    if exists (
      select 1 from jsonb_array_elements(exemptions) x
      left join public.vehicles v on v.id = (x->>'vehicleId')::uuid and v.site_id = site
      where v.id is null or nullif(btrim(x->>'reason'), '') is null
        or length(btrim(x->>'reason')) > 500
    ) then
      raise exception 'invalid exemption' using errcode = 'P0422';
    end if;
  end if;

  delete from public.daily_schedule_snapshots where schedule_date = d and site_id = site;
  if kind = 'operating' then
    if exists (
      select 1 from public.vehicles v
      join public.daily_schedule_snapshots snap
        on snap.schedule_date = d and snap.vehicle_id = v.id and snap.site_id <> site
      where v.site_id = site and v.category = 'road' and v.active
        and d >= v.active_from and (v.active_until is null or d <= v.active_until)
    ) then
      raise exception 'vehicle already scheduled at another site' using errcode = 'PT409';
    end if;
    insert into public.daily_schedule_snapshots(
      schedule_date, site_id, vehicle_id, vehicle_registration_snapshot,
      vehicle_fleet_code_snapshot, site_name_snapshot, expected, exempt_reason, captured_by
    )
    select d, site, v.id, coalesce(v.registration, v.serial_no, v.fleet_code), v.fleet_code, s.name,
      (ex.reason is null), ex.reason, p_actor
    from public.vehicles v
    left join (
      select (x->>'vehicleId')::uuid as vehicle_id, btrim(x->>'reason') as reason
      from jsonb_array_elements(exemptions) x
    ) ex on ex.vehicle_id = v.id
    where v.site_id = site and v.category = 'road' and v.active
      and d >= v.active_from and (v.active_until is null or d <= v.active_until);

    select count(*) filter (where expected), count(*) filter (where not expected)
      into expected_cnt, exempt_cnt
      from public.daily_schedule_snapshots where schedule_date = d and site_id = site;
  end if;

  reply := jsonb_build_object(
    'scheduleDate', d, 'siteId', site, 'dayType', kind, 'version', new_ver,
    'expectedCount', expected_cnt, 'exemptCount', exempt_cnt
  );
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
    values (p_actor, 'schedule.capture', 'schedule_day', site, reply);
  update private.request_keys set result = reply
    where actor_id = p_actor and operation = 'schedule.capture'
      and idempotency_key = (p_body->>'idempotencyKey')::uuid;
  return reply;
end $$;

-- Reassert strict service-only grants on replaced functions and new helper.
revoke all on function private.category_for_asset_type(public.asset_type)
  from public, anon, authenticated;
revoke all on function public.staff_context(uuid, uuid, text),
  public.fleet_mutate(uuid, uuid, jsonb),
  public.create_draft(uuid, uuid, jsonb),
  public.capture_schedule_day(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.staff_context(uuid, uuid, text),
  public.fleet_mutate(uuid, uuid, jsonb),
  public.create_draft(uuid, uuid, jsonb),
  public.capture_schedule_day(uuid, uuid, jsonb)
  to service_role;

commit;
