begin;

-- Phase 5: explicit daily schedule snapshots, scoped reporting/CSV export,
-- sanitized admin audit feed and integration health/requeue contracts.
create table public.schedule_days (
  schedule_date date not null,
  site_id uuid not null references public.sites(id) on delete restrict,
  day_type text not null check (day_type in ('operating','weekend','holiday','exempt')),
  note text check (note is null or length(btrim(note)) between 1 and 500),
  version integer not null default 1 check (version > 0),
  captured_by uuid not null references public.profiles(id) on delete restrict,
  captured_at timestamptz not null default now(),
  primary key (schedule_date, site_id),
  check (day_type = 'operating' or note is not null)
);

create table public.daily_schedule_snapshots (
  id uuid primary key default gen_random_uuid(),
  schedule_date date not null,
  site_id uuid not null references public.sites(id) on delete restrict,
  vehicle_id uuid not null references public.vehicles(id) on delete restrict,
  vehicle_registration_snapshot text not null
    check (length(btrim(vehicle_registration_snapshot)) between 1 and 32),
  site_name_snapshot text not null
    check (length(btrim(site_name_snapshot)) between 1 and 120),
  expected boolean not null default true,
  exempt_reason text check (exempt_reason is null or length(btrim(exempt_reason)) between 1 and 500),
  captured_by uuid not null references public.profiles(id) on delete restrict,
  captured_at timestamptz not null default now(),
  unique (schedule_date, vehicle_id),
  foreign key (schedule_date, site_id)
    references public.schedule_days(schedule_date, site_id) on delete restrict,
  check (expected or exempt_reason is not null)
);

create index schedule_snapshots_site_date
  on public.daily_schedule_snapshots(site_id, schedule_date desc);
create index inspections_date_state_site
  on public.inspections(inspection_date desc, state, site_id);
create index defects_state_created
  on public.defects(state, created_at desc);
create index audit_actor_action_idx
  on public.audit_logs(actor_id, action, created_at desc);

alter table public.schedule_days enable row level security;
alter table public.daily_schedule_snapshots enable row level security;
revoke all on table public.schedule_days, public.daily_schedule_snapshots
  from public, anon, authenticated;

-- Past schedule denominators stay immutable so later fleet transfers or edits
-- never rewrite historical compliance reports.
create function private.protect_past_schedule() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.schedule_date < private.colombo_today() then
    raise exception 'historical schedule locked' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger lock_past_schedule_days before update or delete on public.schedule_days
  for each row execute function private.protect_past_schedule();
create trigger lock_past_schedule_snapshots before update or delete on public.daily_schedule_snapshots
  for each row execute function private.protect_past_schedule();

create function private.rate_limit(p_actor uuid, p_max int) returns void
language plpgsql set search_path = '' as $$
declare n int;
begin
  insert into private.staff_limits as lim values (p_actor, now(), 1)
    on conflict(actor_id) do update set
      started = case when lim.started < now() - interval '1 minute' then now() else lim.started end,
      calls = case when lim.started < now() - interval '1 minute' then 1 else lim.calls + 1 end
    returning calls into n;
  if n > p_max then
    raise exception 'rate limited' using errcode = 'P0429';
  end if;
end $$;

create function private.executive_scope_sites(
  p_actor uuid,
  p_role public.app_role,
  p_site uuid
) returns uuid[]
language plpgsql stable set search_path = '' as $$
declare assigned uuid[];
begin
  if p_role = 'junior' then
    select coalesce(array_agg(m.site_id order by m.site_id), '{}'::uuid[])
      into assigned
      from public.site_memberships m
      where m.profile_id = p_actor;
    if p_site is not null then
      if not (p_site = any(assigned)) then
        raise exception 'access denied' using errcode = '42501';
      end if;
      return array[p_site];
    end if;
    return assigned;
  elsif p_role in ('senior','admin') then
    if p_site is not null then return array[p_site]; end if;
    return null;
  end if;
  raise exception 'access denied' using errcode = '42501';
end $$;

create function private.sanitize_audit_metadata(p_meta jsonb, p_depth int default 0)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  k text; v jsonb; raw text;
  out_obj jsonb := '{}'::jsonb;
  out_arr jsonb := '[]'::jsonb;
  n int := 0;
begin
  if p_meta is null or jsonb_typeof(p_meta) = 'null' then return 'null'::jsonb; end if;
  if p_depth > 4 then return '"[truncated]"'::jsonb; end if;
  if jsonb_typeof(p_meta) = 'object' then
    for k, v in select key, value from jsonb_each(p_meta) loop
      n := n + 1;
      if n > 40 then
        out_obj := out_obj || jsonb_build_object('_truncated', true);
        exit;
      end if;
      if lower(k) ~ '(password|secret|token|email|authorization|cookie|credential|refresh|apikey|api_key|drive_file|drivefile|spreadsheet|lease|worker)' then
        out_obj := out_obj || jsonb_build_object(k, '[redacted]');
      else
        out_obj := out_obj || jsonb_build_object(k, private.sanitize_audit_metadata(v, p_depth + 1));
      end if;
    end loop;
    return out_obj;
  elsif jsonb_typeof(p_meta) = 'array' then
    for v in select value from jsonb_array_elements(p_meta) loop
      n := n + 1;
      if n > 25 then
        out_arr := out_arr || jsonb_build_array('[truncated]');
        exit;
      end if;
      out_arr := out_arr || jsonb_build_array(private.sanitize_audit_metadata(v, p_depth + 1));
    end loop;
    return out_arr;
  elsif jsonb_typeof(p_meta) = 'string' then
    raw := p_meta #>> '{}';
    if raw ~* '^(sb_secret_|ghp_|github_pat_|AIza|sk-|ya29\.|1//|bearer |eyJ[A-Za-z0-9_-]{15,})'
       or raw ~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+' then
      return '"[redacted]"'::jsonb;
    end if;
    if length(raw) > 300 then
      return to_jsonb(left(raw, 300) || '...');
    end if;
    return p_meta;
  end if;
  return p_meta;
end $$;

create function private.safe_error_code(p_error text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_error is null or btrim(p_error) = '' then null
    when p_error ~ '^[A-Z0-9_]{1,48}$' then p_error
    else 'INTERNAL_ERROR'
  end;
$$;

-- A02 remains pending company approval; explicit demo activation gates
-- capturing provisional operating schedules.
create function public.capture_schedule_day(p_actor uuid, p_session uuid, p_body jsonb)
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
  if kind not in ('operating','weekend','holiday','exempt')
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
      raise exception 'stale schedule' using errcode = '40001';
    end if;
    insert into public.schedule_days(schedule_date, site_id, day_type, note, version, captured_by)
      values (d, site, kind, note_text, 1, p_actor)
      returning version into new_ver;
  else
    if expected_ver is distinct from prior.version then
      raise exception 'stale schedule' using errcode = '40001';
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
      raise exception 'vehicle already scheduled at another site' using errcode = '40001';
    end if;
    insert into public.daily_schedule_snapshots(
      schedule_date, site_id, vehicle_id, vehicle_registration_snapshot,
      site_name_snapshot, expected, exempt_reason, captured_by
    )
    select d, site, v.id, v.registration, s.name,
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

create function public.executive_overview(p_actor uuid, p_session uuid, p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.app_role;
  today date := private.colombo_today();
  d_from date := coalesce((p_body->>'dateFrom')::date, today);
  d_to date := coalesce((p_body->>'dateTo')::date, today);
  site_filter uuid := (p_body->>'siteId')::uuid;
  vehicle_filter text := nullif(upper(btrim(p_body->>'vehicle')), '');
  status_filter text := coalesce(nullif(p_body->>'status', ''), 'all');
  scoped_sites uuid[];
  sites_json jsonb;
  expected_cnt int := 0;
  exempt_cnt int := 0;
  completed_cnt int := 0;
  submitted_cnt int := 0;
  configured_site_days int := 0;
  active_site_count int := 0;
  total_site_days int := 0;
  defects_json jsonb;
  sync_json jsonb;
  missing_json jsonb;
  daily_json jsonb;
  days_json jsonb;
  open_backlog int := 0;
begin
  r := private.require_actor(p_actor, p_session);
  if r not in ('junior','senior','admin') then
    raise exception 'access denied' using errcode = '42501';
  end if;
  perform private.rate_limit(p_actor, 60);
  if d_from > d_to or (d_to - d_from) > 92
     or status_filter not in ('all','with_defects','no_defects') then
    raise exception 'invalid range' using errcode = 'P0422';
  end if;
  scoped_sites := private.executive_scope_sites(p_actor, r, site_filter);

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'active', s.active)
    order by s.name, s.id), '[]'::jsonb)
    into sites_json
    from public.sites s
    where (r in ('senior','admin') or exists (
      select 1 from public.site_memberships m where m.profile_id = p_actor and m.site_id = s.id
    ));

  select count(*)::int into active_site_count
    from public.sites s
    where s.active and (scoped_sites is null or s.id = any(scoped_sites));
  total_site_days := active_site_count * ((d_to - d_from) + 1);

  select count(*)::int into configured_site_days
    from public.schedule_days sd
    where sd.schedule_date between d_from and d_to
      and (scoped_sites is null or sd.site_id = any(scoped_sites));

  select
    count(*) filter (where sd.day_type = 'operating' and snap.expected)::int,
    count(*) filter (where not snap.expected)::int,
    count(*) filter (where sd.day_type = 'operating' and snap.expected and exists (
      select 1 from public.inspections i
      where i.state = 'submitted' and i.inspection_date = snap.schedule_date
        and i.vehicle_id = snap.vehicle_id and i.slot = 'daily'
    ))::int
    into expected_cnt, exempt_cnt, completed_cnt
    from public.daily_schedule_snapshots snap
    join public.schedule_days sd
      on sd.schedule_date = snap.schedule_date and sd.site_id = snap.site_id
    where snap.schedule_date between d_from and d_to
      and (scoped_sites is null or snap.site_id = any(scoped_sites))
      and (vehicle_filter is null or snap.vehicle_registration_snapshot = vehicle_filter);

  select count(*)::int into submitted_cnt
    from public.inspections i
    where i.state = 'submitted' and i.inspection_date between d_from and d_to
      and (scoped_sites is null or i.site_id = any(scoped_sites))
      and (vehicle_filter is null or i.vehicle_registration_snapshot = vehicle_filter)
      and case status_filter
        when 'with_defects' then exists (select 1 from public.defects d where d.inspection_id = i.id)
        when 'no_defects' then not exists (select 1 from public.defects d where d.inspection_id = i.id)
        else true
      end;

  select coalesce(jsonb_agg(row_data), '[]'::jsonb) into missing_json
    from (
      select jsonb_build_object(
        'scheduleDate', snap.schedule_date,
        'vehicleId', snap.vehicle_id,
        'registration', snap.vehicle_registration_snapshot,
        'siteId', snap.site_id,
        'siteName', snap.site_name_snapshot
      ) as row_data
      from public.daily_schedule_snapshots snap
      join public.schedule_days sd
        on sd.schedule_date = snap.schedule_date and sd.site_id = snap.site_id
      where sd.day_type = 'operating' and snap.expected
        and snap.schedule_date between d_from and d_to
        and (scoped_sites is null or snap.site_id = any(scoped_sites))
        and (vehicle_filter is null or snap.vehicle_registration_snapshot = vehicle_filter)
        and not exists (
          select 1 from public.inspections i
          where i.state = 'submitted' and i.inspection_date = snap.schedule_date
            and i.vehicle_id = snap.vehicle_id and i.slot = 'daily'
        )
      order by snap.schedule_date desc, snap.site_name_snapshot, snap.vehicle_registration_snapshot
      limit 50
    ) q;

  select jsonb_build_object(
    'open', count(*) filter (where d.state = 'open')::int,
    'underReview', count(*) filter (where d.state = 'under_review')::int,
    'resolved', count(*) filter (where d.state = 'resolved')::int,
    'closed', count(*) filter (where d.state = 'closed')::int,
    'total', count(*)::int
  ) into defects_json
    from public.defects d
    join public.inspections i on i.id = d.inspection_id
    where i.state = 'submitted' and i.inspection_date between d_from and d_to
      and (scoped_sites is null or i.site_id = any(scoped_sites))
      and (vehicle_filter is null or i.vehicle_registration_snapshot = vehicle_filter);

  select count(*)::int into open_backlog
    from public.defects d
    join public.inspections i on i.id = d.inspection_id
    where i.state = 'submitted' and d.state in ('open','under_review')
      and (scoped_sites is null or i.site_id = any(scoped_sites));

  select jsonb_build_object(
    'pending', count(*) filter (where j.state in ('pending','processing','retry'))::int,
    'attention', count(*) filter (where j.state = 'dead')::int,
    'synced', count(*) filter (where j.state = 'done')::int
  ) into sync_json
    from public.sync_jobs j
    join public.inspections i on i.id = j.inspection_id
    where i.state = 'submitted' and i.inspection_date between d_from and d_to
      and (scoped_sites is null or i.site_id = any(scoped_sites))
      and (vehicle_filter is null or i.vehicle_registration_snapshot = vehicle_filter);

  select coalesce(jsonb_agg(jsonb_build_object(
    'scheduleDate', sd.schedule_date,
    'siteId', sd.site_id,
    'siteName', s.name,
    'dayType', sd.day_type,
    'note', sd.note,
    'version', sd.version
  ) order by sd.schedule_date desc, s.name, sd.site_id), '[]'::jsonb)
    into days_json
    from public.schedule_days sd
    join public.sites s on s.id = sd.site_id
    where sd.schedule_date between d_from and d_to
      and (scoped_sites is null or sd.site_id = any(scoped_sites));

  select coalesce(jsonb_agg(jsonb_build_object(
    'date', g.d::date,
    'scheduleConfigured', coalesce(day_agg.configured, 0) > 0,
    'dayTypes', coalesce(day_agg.types, '[]'::jsonb),
    'expected', coalesce(snap_agg.expected, 0),
    'exempt', coalesce(snap_agg.exempt, 0),
    'completed', coalesce(snap_agg.completed, 0),
    'missing', greatest(0, coalesce(snap_agg.expected, 0) - coalesce(snap_agg.completed, 0)),
    'submitted', coalesce(ins_agg.submitted, 0),
    'defectsRecorded', coalesce(ins_agg.defects, 0)
  ) order by g.d desc), '[]'::jsonb)
    into daily_json
    from generate_series(d_from, d_to, interval '1 day') g(d)
    left join lateral (
      select count(*)::int as configured,
        jsonb_agg(distinct sd.day_type order by sd.day_type) as types
      from public.schedule_days sd
      where sd.schedule_date = g.d::date
        and (scoped_sites is null or sd.site_id = any(scoped_sites))
    ) day_agg on true
    left join lateral (
      select
        count(*) filter (where sd.day_type = 'operating' and snap.expected)::int as expected,
        count(*) filter (where not snap.expected)::int as exempt,
        count(*) filter (where sd.day_type = 'operating' and snap.expected and exists (
          select 1 from public.inspections i
          where i.state = 'submitted' and i.inspection_date = snap.schedule_date
            and i.vehicle_id = snap.vehicle_id and i.slot = 'daily'
        ))::int as completed
      from public.daily_schedule_snapshots snap
      join public.schedule_days sd
        on sd.schedule_date = snap.schedule_date and sd.site_id = snap.site_id
      where snap.schedule_date = g.d::date
        and (scoped_sites is null or snap.site_id = any(scoped_sites))
        and (vehicle_filter is null or snap.vehicle_registration_snapshot = vehicle_filter)
    ) snap_agg on true
    left join lateral (
      select
        count(*)::int as submitted,
        coalesce(sum((select count(*)::int from public.defects d where d.inspection_id = i.id)), 0)::int as defects
      from public.inspections i
      where i.state = 'submitted' and i.inspection_date = g.d::date
        and (scoped_sites is null or i.site_id = any(scoped_sites))
        and (vehicle_filter is null or i.vehicle_registration_snapshot = vehicle_filter)
        and case status_filter
          when 'with_defects' then exists (select 1 from public.defects d where d.inspection_id = i.id)
          when 'no_defects' then not exists (select 1 from public.defects d where d.inspection_id = i.id)
          else true
        end
    ) ins_agg on true;

  return jsonb_build_object(
    'today', today,
    'dateFrom', d_from,
    'dateTo', d_to,
    'scheduleConfigured', (total_site_days > 0 and configured_site_days >= total_site_days),
    'configuredSiteDays', configured_site_days,
    'totalSiteDays', total_site_days,
    'expected', expected_cnt,
    'exempt', exempt_cnt,
    'completed', completed_cnt,
    'missing', greatest(0, expected_cnt - completed_cnt),
    'submitted', submitted_cnt,
    'missingVehicles', missing_json,
    'defects', defects_json || jsonb_build_object('openBacklog', open_backlog),
    'sync', sync_json,
    'scheduleDays', days_json,
    'daily', daily_json,
    'sites', sites_json
  );
end $$;

create function public.report_export(p_actor uuid, p_session uuid, p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.app_role;
  d_from date := (p_body->>'dateFrom')::date;
  d_to date := (p_body->>'dateTo')::date;
  site_filter uuid := (p_body->>'siteId')::uuid;
  vehicle_filter text := nullif(upper(btrim(p_body->>'vehicle')), '');
  status_filter text := coalesce(nullif(p_body->>'status', ''), 'all');
  scoped_sites uuid[];
  rows_json jsonb;
  row_cnt int := 0;
  is_truncated boolean := false;
  expected_cnt int := 0;
  completed_cnt int := 0;
  configured_cnt int := 0;
begin
  r := private.require_actor(p_actor, p_session);
  if r not in ('junior','senior','admin') then
    raise exception 'access denied' using errcode = '42501';
  end if;
  perform private.rate_limit(p_actor, 20);
  if d_from is null or d_to is null or d_from > d_to or (d_to - d_from) > 92
     or status_filter not in ('all','with_defects','no_defects') then
    raise exception 'invalid range' using errcode = 'P0422';
  end if;
  scoped_sites := private.executive_scope_sites(p_actor, r, site_filter);

  with matched as (
    select
      i.id, i.reference, i.inspection_date, i.submitted_at,
      i.vehicle_registration_snapshot as registration,
      i.site_name_snapshot as site,
      i.supervisor_name_snapshot as supervisor,
      coalesce(i.driver_name_snapshot, '') as driver,
      i.mileage_km,
      t.code as template_code,
      t.version as template_version,
      i.attested,
      coalesce(i.additional_remarks, '') as additional_remarks,
      (select count(*)::int from public.defects d where d.inspection_id = i.id) as defect_count,
      (select count(*)::int from public.defects d where d.inspection_id = i.id and d.state in ('open','under_review')) as open_defect_count,
      (select count(*)::int from public.inspection_corrections c where c.inspection_id = i.id) as correction_count,
      (select case
        when bool_or(j.state = 'dead') then 'attention'
        when bool_or(j.state <> 'done') then 'pending'
        when count(*) > 0 then 'synced'
        else 'none'
      end from public.sync_jobs j where j.inspection_id = i.id) as sync_status
    from public.inspections i
    join public.checklist_templates t on t.id = i.template_id
    where i.state = 'submitted' and i.inspection_date between d_from and d_to
      and (scoped_sites is null or i.site_id = any(scoped_sites))
      and (vehicle_filter is null or i.vehicle_registration_snapshot = vehicle_filter)
      and case status_filter
        when 'with_defects' then exists (select 1 from public.defects d where d.inspection_id = i.id)
        when 'no_defects' then not exists (select 1 from public.defects d where d.inspection_id = i.id)
        else true
      end
    order by i.inspection_date desc, i.submitted_at desc, i.id
    limit 1001
  ),
  bounded as (select * from matched limit 1000)
  select
    (select count(*)::int > 1000 from matched),
    (select count(*)::int from bounded),
    coalesce((select jsonb_agg(jsonb_build_object(
      'reference', b.reference,
      'inspectionDate', b.inspection_date,
      'submittedAt', b.submitted_at,
      'registration', b.registration,
      'site', b.site,
      'supervisor', b.supervisor,
      'driver', b.driver,
      'mileageKm', b.mileage_km,
      'template', b.template_code || ' v' || b.template_version,
      'status', case when b.defect_count > 0 then 'Defects recorded' else 'No defects recorded' end,
      'defectCount', b.defect_count,
      'openDefectCount', b.open_defect_count,
      'correctionCount', b.correction_count,
      'syncStatus', b.sync_status,
      'attested', b.attested,
      'additionalRemarks', b.additional_remarks
    ) order by b.inspection_date desc, b.submitted_at desc, b.id) from bounded b), '[]'::jsonb)
    into is_truncated, row_cnt, rows_json;

  select count(*)::int into configured_cnt
    from public.schedule_days sd
    where sd.schedule_date between d_from and d_to
      and (scoped_sites is null or sd.site_id = any(scoped_sites));

  select
    count(*) filter (where sd.day_type = 'operating' and snap.expected)::int,
    count(*) filter (where sd.day_type = 'operating' and snap.expected and exists (
      select 1 from public.inspections i
      where i.state = 'submitted' and i.inspection_date = snap.schedule_date
        and i.vehicle_id = snap.vehicle_id and i.slot = 'daily'
    ))::int
    into expected_cnt, completed_cnt
    from public.daily_schedule_snapshots snap
    join public.schedule_days sd
      on sd.schedule_date = snap.schedule_date and sd.site_id = snap.site_id
    where snap.schedule_date between d_from and d_to
      and (scoped_sites is null or snap.site_id = any(scoped_sites))
      and (vehicle_filter is null or snap.vehicle_registration_snapshot = vehicle_filter);

  insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
    values (
      p_actor, 'report.export', 'report', site_filter,
      jsonb_build_object(
        'dateFrom', d_from, 'dateTo', d_to, 'status', status_filter,
        'hasVehicleFilter', vehicle_filter is not null,
        'rowCount', row_cnt, 'truncated', is_truncated
      )
    );

  return jsonb_build_object(
    'rows', rows_json,
    'rowCount', row_cnt,
    'truncated', is_truncated,
    'summary', jsonb_build_object(
      'scheduleConfigured', configured_cnt > 0,
      'expected', expected_cnt,
      'completed', completed_cnt,
      'missing', greatest(0, expected_cnt - completed_cnt)
    )
  );
end $$;

create function public.audit_feed(p_actor uuid, p_session uuid, p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.app_role;
  d_from date := (p_body->>'dateFrom')::date;
  d_to date := (p_body->>'dateTo')::date;
  action_prefix text := nullif(btrim(p_body->>'action'), '');
  entity_filter text := nullif(btrim(p_body->>'entityType'), '');
  actor_filter uuid := (p_body->>'actorId')::uuid;
  page_no int := coalesce((p_body->>'page')::int, 0);
  entries_json jsonb;
  has_next boolean := false;
begin
  r := private.require_actor(p_actor, p_session);
  if r <> 'admin' then
    raise exception 'access denied' using errcode = '42501';
  end if;
  perform private.rate_limit(p_actor, 60);
  if page_no < 0 or page_no > 10000 or (d_from is not null and d_to is not null and d_from > d_to) then
    raise exception 'invalid filter' using errcode = 'P0422';
  end if;

  with matched as (
    select
      a.id, a.created_at, a.action, a.entity_type, a.entity_id,
      a.actor_id, p.display_name as actor_name, p.role as actor_role,
      private.sanitize_audit_metadata(a.metadata) as metadata
    from public.audit_logs a
    left join public.profiles p on p.id = a.actor_id
    where (d_from is null or (a.created_at at time zone 'Asia/Colombo')::date >= d_from)
      and (d_to is null or (a.created_at at time zone 'Asia/Colombo')::date <= d_to)
      and (action_prefix is null or left(a.action, length(action_prefix)) = action_prefix)
      and (entity_filter is null or a.entity_type = entity_filter)
      and (actor_filter is null or a.actor_id = actor_filter)
    order by a.created_at desc, a.id desc
    limit 26 offset (page_no * 25)
  ),
  page_rows as (select * from matched order by created_at desc, id desc limit 25)
  select
    (select count(*)::int > 25 from matched),
    coalesce((select jsonb_agg(jsonb_build_object(
      'id', x.id,
      'createdAt', x.created_at,
      'action', x.action,
      'entityType', x.entity_type,
      'entityId', x.entity_id,
      'actorId', x.actor_id,
      'actorName', coalesce(x.actor_name, 'System'),
      'actorRole', x.actor_role,
      'metadata', x.metadata
    ) order by x.created_at desc, x.id desc) from page_rows x), '[]'::jsonb)
    into has_next, entries_json;

  return jsonb_build_object('entries', entries_json, 'hasNext', has_next, 'page', page_no);
end $$;

create function public.integration_health_read(p_actor uuid, p_session uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.app_role;
  mode_val text;
  queue_json jsonb;
  storage_json jsonb;
  errors_json jsonb;
  jobs_json jsonb := '[]'::jsonb;
  books_json jsonb := '[]'::jsonb;
  db_bytes bigint;
  photo_bytes bigint;
  orphan_cnt int;
  oldest_due timestamptz;
  lag_secs int := 0;
begin
  r := private.require_actor(p_actor, p_session);
  if r not in ('senior','admin') then
    raise exception 'access denied' using errcode = '42501';
  end if;
  perform private.rate_limit(p_actor, 60);

  select coalesce((select mode from private.integration_mode limit 1), 'unconfigured') into mode_val;

  select min(j.next_attempt_at) into oldest_due
    from public.sync_jobs j
    where (j.state in ('pending','retry') and j.next_attempt_at <= now())
       or (j.state = 'processing' and j.locked_until <= now());
  if oldest_due is not null then
    lag_secs := greatest(0, floor(extract(epoch from (now() - oldest_due)))::int);
  end if;

  select jsonb_build_object(
    'pending', count(*) filter (where state = 'pending')::int,
    'processing', count(*) filter (where state = 'processing')::int,
    'retry', count(*) filter (where state = 'retry')::int,
    'done', count(*) filter (where state = 'done')::int,
    'dead', count(*) filter (where state = 'dead')::int,
    'oldestDueAt', oldest_due,
    'lagSeconds', lag_secs,
    'maxAttempts', coalesce(max(attempts) filter (where state in ('pending','retry','dead')), 0)::int,
    'lastCompletedAt', max(completed_at),
    'lastReconciledAt', max(checked_at)
  ) into queue_json from public.sync_jobs;

  select pg_database_size(current_database())::bigint into db_bytes;
  select coalesce(sum(bytes) filter (where status = 'ready'), 0)::bigint into photo_bytes
    from public.inspection_photos;
  select count(*)::int into orphan_cnt from private.orphan_review where reviewed_at is null;

  select jsonb_build_object(
    'readyPhotos', count(*) filter (where status = 'ready')::int,
    'reservedPhotos', count(*) filter (where status = 'reserved')::int,
    'failedPhotos', count(*) filter (where status = 'failed')::int,
    'removedPhotos', count(*) filter (where status = 'removed')::int,
    'photoBytes', photo_bytes,
    'orphanReviewPending', orphan_cnt,
    'dbBytes', db_bytes,
    'dbQuotaBytes', 500000000::bigint,
    'driveQuotaBytes', 15000000000::bigint
  ) into storage_json from public.inspection_photos;

  select coalesce(jsonb_agg(jsonb_build_object(
    'code', e.code, 'count', e.cnt, 'latestAt', e.latest_at
  ) order by e.cnt desc, e.code), '[]'::jsonb)
    into errors_json
    from (
      select private.safe_error_code(j.last_error) as code,
        count(*)::int as cnt,
        max(j.created_at) as latest_at
      from public.sync_jobs j
      where j.state in ('retry','dead') and j.last_error is not null
      group by private.safe_error_code(j.last_error)
      limit 20
    ) e;

  if r = 'admin' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id,
      'inspectionId', x.inspection_id,
      'reference', x.reference,
      'eventKind', x.event_kind,
      'state', x.state,
      'attempts', x.attempts,
      'nextAttemptAt', x.next_attempt_at,
      'lastError', x.last_error,
      'reconciling', x.reconciling,
      'createdAt', x.created_at
    ) order by x.priority, x.next_attempt_at, x.id), '[]'::jsonb)
      into jobs_json
      from (
        select j.id, j.inspection_id, i.reference,
          case
            when j.event_key like 'inspection:%' then 'inspection'
            when j.event_key like 'defect.review:%' then 'defect.review'
            when j.event_key like 'inspection.correct:%' then 'inspection.correct'
            else 'other'
          end as event_kind,
          j.state, j.attempts, j.next_attempt_at,
          private.safe_error_code(j.last_error) as last_error,
          j.reconciling, j.created_at,
          case when j.state = 'dead' then 0 else 1 end as priority
        from public.sync_jobs j
        join public.inspections i on i.id = j.inspection_id
        where j.state in ('dead','retry')
        order by priority, j.next_attempt_at, j.id
        limit 25
      ) x;

    select coalesce(jsonb_agg(jsonb_build_object(
      'period', w.workbook_period, 'configured', true, 'createdAt', w.created_at
    ) order by w.workbook_period desc), '[]'::jsonb)
      into books_json
      from private.workbooks w;
  end if;

  return jsonb_build_object(
    'mode', mode_val,
    'demoEnabled', private.demo_enabled(),
    'canRetry', (r = 'admin'),
    'checkedAt', clock_timestamp(),
    'queue', queue_json,
    'storage', storage_json,
    'errorSummary', errors_json,
    'jobs', jobs_json,
    'workbooks', books_json
  );
end $$;

create function public.requeue_sync_job(p_actor uuid, p_session uuid, p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.app_role;
  target uuid := (p_body->>'jobId')::uuid;
  j public.sync_jobs%rowtype;
  previous jsonb;
  reply jsonb;
begin
  r := private.require_actor(p_actor, p_session);
  if r <> 'admin' then
    raise exception 'access denied' using errcode = '42501';
  end if;
  perform private.rate_limit(p_actor, 30);
  if not exists (select from private.integration_mode) then
    raise exception 'integration disabled' using errcode = '42501';
  end if;
  previous := private.replay(p_actor, 'mirror.requeue', p_body);
  if previous is not null then return previous; end if;

  select * into j from public.sync_jobs where id = target for update;
  if not found then
    raise exception 'unavailable' using errcode = '42501';
  end if;
  if j.state = 'done' or (j.state = 'processing' and j.locked_until > now()) then
    raise exception 'job not retryable' using errcode = '40001';
  end if;

  update public.sync_jobs
    set state = 'retry', attempts = 0, next_attempt_at = now(),
        locked_until = null, lease_token = null, worker_id = null
    where id = target;

  reply := jsonb_build_object('jobId', target, 'state', 'retry', 'requeued', true);
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
    values (
      p_actor, 'mirror.requeue', 'sync_job', target,
      jsonb_build_object(
        'priorState', j.state, 'priorAttempts', j.attempts,
        'priorError', private.safe_error_code(j.last_error)
      )
    );
  update private.request_keys set result = reply
    where actor_id = p_actor and operation = 'mirror.requeue'
      and idempotency_key = (p_body->>'idempotencyKey')::uuid;
  return reply;
end $$;

revoke all on function private.protect_past_schedule(), private.rate_limit(uuid,int),
  private.executive_scope_sites(uuid,public.app_role,uuid),
  private.sanitize_audit_metadata(jsonb,int), private.safe_error_code(text)
  from public, anon, authenticated;
revoke all on function public.capture_schedule_day(uuid,uuid,jsonb),
  public.executive_overview(uuid,uuid,jsonb),
  public.report_export(uuid,uuid,jsonb),
  public.audit_feed(uuid,uuid,jsonb),
  public.integration_health_read(uuid,uuid),
  public.requeue_sync_job(uuid,uuid,jsonb)
  from public, anon, authenticated;
grant execute on function public.capture_schedule_day(uuid,uuid,jsonb),
  public.executive_overview(uuid,uuid,jsonb),
  public.report_export(uuid,uuid,jsonb),
  public.audit_feed(uuid,uuid,jsonb),
  public.integration_health_read(uuid,uuid),
  public.requeue_sync_job(uuid,uuid,jsonb)
  to service_role;

commit;
