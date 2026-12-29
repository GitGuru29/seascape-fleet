begin;

-- Only Auth sessions started after the last credential change may read business data.
alter table public.profiles
  add column version integer not null default 1 check (version > 0),
  add column valid_after timestamptz not null default '-infinity',
  add column credential_lock timestamptz;
alter table public.assignments
  add column version integer not null default 1 check (version > 0),
  add column cancelled_at timestamptz;
do $$
declare t text;
begin
  foreach t in array array['vehicles','sites','drivers'] loop
    execute format('alter table public.%I
      add column version integer not null default 1 check (version > 0),
      add column active_from date not null default (now() at time zone ''Asia/Colombo'')::date,
      add column active_until date,
      add check (active_until is null or active_until >= active_from)', t);
  end loop;
end $$;

grant usage on schema private to authenticated, service_role;
revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all sequences in schema private from public, anon, authenticated;

create function private.session_valid(p_actor uuid, p_session uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p join auth.sessions s on s.user_id=p.id
    where p.id=p_actor and p.active and s.id=p_session and s.created_at>=p.valid_after
      and (s.not_after is null or s.not_after>now())
  );
$$;
create function private.current_session_valid()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.session_valid(auth.uid(),(auth.jwt()->>'session_id')::uuid);
$$;
create function private.colombo_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Colombo')::date;
$$;
create function private.role_of_me() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles
  where id=auth.uid() and active and not must_change_password and private.current_session_valid();
$$;
create function private.can_read_site(p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_of_me() in ('admin','senior'),false)
    or (private.role_of_me()='junior' and exists(
        select 1 from public.site_memberships m where m.profile_id=auth.uid() and m.site_id=p_site));
$$;
create function private.assigned_vehicle(p_vehicle uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.role_of_me()='supervisor' and exists(
    select 1 from public.assignments a join public.vehicles v on v.id=a.vehicle_id
    join public.sites s on s.id=v.site_id
    where a.supervisor_id=auth.uid() and a.vehicle_id=p_vehicle and a.cancelled_at is null
      and v.active and s.active and private.colombo_today() >= greatest(v.active_from,s.active_from)
      and (v.active_until is null or v.active_until>=private.colombo_today())
      and (s.active_until is null or s.active_until>=private.colombo_today())
      and a.valid_from<=private.colombo_today()
      and (a.valid_until is null or a.valid_until>=private.colombo_today()));
$$;
create function private.can_read_inspection(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.inspections i where i.id=p_id and (
    (private.role_of_me()='supervisor' and i.supervisor_id=auth.uid()
      and (i.state='submitted' or (private.assigned_vehicle(i.vehicle_id)
        and exists(select from public.vehicles v where v.id=i.vehicle_id and v.site_id=i.site_id))))
    or (i.state='submitted' and private.can_read_site(i.site_id))));
$$;
create function private.can_read_defect(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.defects d
    where d.id=p_id and private.can_read_inspection(d.inspection_id));
$$;
create function private.can_read_directory_site(p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_read_site(p_site) or
    (private.role_of_me()='supervisor' and exists(
      select 1 from public.vehicles v where v.site_id=p_site and private.assigned_vehicle(v.id)));
$$;
revoke execute on all functions in schema private from public,anon,authenticated;
grant execute on function private.current_session_valid(),private.colombo_today(),
 private.role_of_me(),private.can_read_site(uuid),private.assigned_vehicle(uuid),
 private.can_read_inspection(uuid),private.can_read_defect(uuid),
 private.can_read_directory_site(uuid) to authenticated;
grant execute on function private.colombo_today() to service_role;

grant select(id,display_name,role,active,must_change_password,version) on public.profiles to authenticated;
grant select on public.sites,public.site_memberships,public.vehicles,
 public.drivers,public.assignments,public.checklist_templates,public.category_templates,
 public.checklist_items,public.inspections,public.inspection_responses,
 public.defects,public.defect_events,public.inspection_corrections to authenticated;
-- Not granted: inspection_photos, sync_jobs, audit_logs. Use scoped Edge endpoints returning sanitized DTOs.
create policy profile_read on public.profiles for select to authenticated
 using ((id=auth.uid() and private.current_session_valid()) or private.role_of_me()='admin'
   or (private.role_of_me()='senior' and role='supervisor' and active));
-- Self profile may remain readable while password-change-required; no operational data.
create policy site_read on public.sites for select to authenticated
 using (private.can_read_directory_site(id));
create policy membership_read on public.site_memberships for select to authenticated
 using (private.role_of_me()='admin' or (private.role_of_me() is not null and profile_id=auth.uid()));
create policy vehicle_read on public.vehicles for select to authenticated
 using (private.can_read_site(site_id) or private.assigned_vehicle(id));
create policy driver_read on public.drivers for select to authenticated
 using (private.can_read_site(site_id) or (private.can_read_directory_site(site_id) and active
    and active_from<=private.colombo_today() and (active_until is null or active_until>=private.colombo_today())));
create policy assignment_read on public.assignments for select to authenticated
 using (private.role_of_me() in ('admin','senior')
    or (private.assigned_vehicle(vehicle_id) and supervisor_id=auth.uid() and cancelled_at is null)
    or exists(select 1 from public.vehicles v where v.id=vehicle_id and private.can_read_site(v.site_id)));
create policy template_read on public.checklist_templates for select to authenticated
 using (private.role_of_me()='admin' or (private.role_of_me() is not null and published_at is not null and not demo_only));
create policy category_template_read on public.category_templates for select to authenticated
 using (exists(select from public.checklist_templates t where t.id=template_id));
create policy item_read on public.checklist_items for select to authenticated
 using (exists(select 1 from public.checklist_templates t where t.id=template_id));
create policy inspection_read on public.inspections for select to authenticated
 using (private.can_read_inspection(id));
create policy response_read on public.inspection_responses for select to authenticated
 using (private.can_read_inspection(inspection_id));
create policy defect_read on public.defects for select to authenticated
 using (private.can_read_inspection(inspection_id));
create policy defect_event_read on public.defect_events for select to authenticated
 using (private.can_read_defect(defect_id));
create policy correction_read on public.inspection_corrections for select to authenticated
 using (private.can_read_inspection(inspection_id));

-- Low-volume administration writes share a lock, including the last-admin check.
-- Inspection transactions in the next phase must recheck the same rows.
create function private.require_actor(p_actor uuid, p_session uuid, pending boolean default false)
returns public.app_role language plpgsql security definer set search_path='' as $$
declare actor public.profiles%rowtype;
begin
  select * into actor from public.profiles where id=p_actor for share;
  if not found or not private.session_valid(p_actor,p_session)
      or actor.must_change_password<>pending or actor.credential_lock is not null then
    raise exception 'access denied' using errcode='42501';
  end if;
  return actor.role;
end $$;

create table private.staff_limits (
  actor_id uuid primary key references public.profiles(id),
  started timestamptz not null,
  calls int not null,
  password_started timestamptz,
  password_calls int not null default 0
);
alter table private.staff_limits enable row level security;
revoke all on private.staff_limits from public,anon,authenticated;

create function public.staff_context(p_actor uuid,p_session uuid,p_operation text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.app_role; n int;
begin
  r:=private.require_actor(p_actor,p_session,p_operation='change-password');
  if p_operation not in ('admin-users','fleet-mutate','change-password')
    or (p_operation='admin-users' and r<>'admin')
    or (p_operation='fleet-mutate' and r not in ('senior','admin')) then
    raise exception 'access denied' using errcode='42501';
  end if;
  if p_operation='change-password' then
    insert into private.staff_limits as lim(actor_id,started,calls,password_started,password_calls)
      values (p_actor,now(),0,now(),1)
      on conflict(actor_id) do update set
        password_started=case when lim.password_started is null or lim.password_started<now()-interval '1 minute' then now() else lim.password_started end,
        password_calls=case when lim.password_started is null or lim.password_started<now()-interval '1 minute' then 1 else lim.password_calls+1 end
      returning password_calls into n;
    if n>5 then raise exception 'rate limited' using errcode='P0429'; end if;
  else
    insert into private.staff_limits as lim(actor_id,started,calls) values (p_actor,now(),1)
      on conflict(actor_id) do update set
        started=case when lim.started<now()-interval '1 minute' then now() else lim.started end,
        calls=case when lim.started<now()-interval '1 minute' then 1 else lim.calls+1 end
      returning calls into n;
    if n>40 then raise exception 'rate limited' using errcode='P0429'; end if;
  end if;
  return jsonb_build_object('role',r);
end $$;

-- Validated bodies contain no passwords. Results never include temporary credentials.
create function private.replay(p_actor uuid,op text,body jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare k uuid:=(body->>'idempotencyKey')::uuid; prev private.request_keys%rowtype;
  digest text:=encode(sha256(convert_to(body::text,'UTF8')),'hex');
begin
  insert into private.request_keys(actor_id,operation,idempotency_key,request_hash)
    values(p_actor,op,k,digest) on conflict do nothing;
  if found then return null; end if;
  select * into strict prev from private.request_keys
    where actor_id=p_actor and operation=op and idempotency_key=k;
  if prev.request_hash<>digest or prev.result is null then raise exception 'key reused' using errcode='PT409'; end if;
  return prev.result || '{"replayed":true}'::jsonb;
end $$;

create function private.record_write(p_actor uuid,op text,body jsonb,
  kind text,target uuid,revision integer,details jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare reply jsonb:=jsonb_build_object('id',target,'version',revision);
begin
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(p_actor,op||'.'||(body->>'action'),kind,target,details || jsonb_build_object('version',revision));
  update private.request_keys set result=reply
    where actor_id=p_actor and operation=op and idempotency_key=(body->>'idempotencyKey')::uuid;
  return reply;
end $$;

-- Claim the key before creating an Auth identity. An interrupted request stays
-- reserved for administrator review. A replay can never issue another secret.
create function public.begin_provision(p_actor uuid,p_session uuid,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previous jsonb;
begin
  perform pg_advisory_xact_lock(190172,2);
  if private.require_actor(p_actor,p_session)<>'admin' or p_body->>'action'<>'create' then
    raise exception 'access denied' using errcode='42501';
  end if;
  previous:=private.replay(p_actor,'account',p_body);
  if previous is not null then return previous; end if;
  return jsonb_build_object('reserved',true);
end $$;

create function public.admin_change_scope(p_actor uuid,p_session uuid,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  cmd text:=p_body->>'action'; target uuid:=(p_body->>'userId')::uuid;
  intended public.app_role:=(p_body->>'role')::public.app_role;
  current_profile public.profiles%rowtype; previous jsonb; site uuid; revision integer;
  before_sites jsonb; meta jsonb:='{}';
begin
  perform pg_advisory_xact_lock(190172,2);
  if private.require_actor(p_actor,p_session)<>'admin' or target=p_actor then
    raise exception 'access denied' using errcode='42501';
  end if;
  if cmd='create' then
    perform 1 from private.request_keys where actor_id=p_actor and operation='account'
      and idempotency_key=(p_body->>'idempotencyKey')::uuid and result is null
      and request_hash=encode(sha256(convert_to((p_body-'userId')::text,'UTF8')),'hex') for update;
    if not found then raise exception 'missing reservation' using errcode='PT409'; end if;
    insert into public.profiles(id,display_name,role)
      values(target,p_body->>'displayName',intended) returning version into revision;
  else
    previous:=private.replay(p_actor,'account',p_body);
    if previous is not null then return previous; end if;
    select * into current_profile from public.profiles where id=target and active for update;
    if not found or current_profile.version is distinct from (p_body->>'version')::integer then
      raise exception 'stale profile' using errcode='PT409';
    end if;
    if current_profile.role='admin' and not exists (
      select from public.profiles where id<>target and active and role='admin' and not must_change_password
    ) then raise exception 'last administrator' using errcode='42501'; end if;
    if cmd='reset' then
      if current_profile.credential_lock > now()-interval '2 minutes' then
        raise exception 'busy' using errcode='PT409';
      end if;
      update public.profiles set must_change_password=true,credential_lock=clock_timestamp(),
        version=version+1 where id=target returning version into revision;
    elsif cmd='disable' then
      update public.profiles set active=false,version=version+1 where id=target returning version into revision;
    elsif cmd='change-role' and current_profile.credential_lock is null then
      if intended <> 'supervisor' and exists(select from public.assignments
        where supervisor_id=target and cancelled_at is null
          and (valid_until is null or valid_until>=private.colombo_today())) then
        raise exception 'end assignments first' using errcode='P0409';
      end if;
      update public.profiles set role=intended,version=version+1 where id=target returning version into revision;
    else raise exception 'invalid action' using errcode='P0422'; end if;
    meta:=jsonb_build_object('priorRole',current_profile.role);
  end if;
  if cmd in ('create','change-role','disable') then
    select coalesce(jsonb_agg(site_id),'[]') into before_sites from public.site_memberships where profile_id=target;
    delete from public.site_memberships where profile_id=target;
    if cmd<>'disable' then
      if (intended='junior') is distinct from (jsonb_array_length(p_body->'scope')>0) then
        raise exception 'invalid scope' using errcode='P0422';
      end if;
      for site in select value::uuid from jsonb_array_elements_text(p_body->'scope') loop
        perform 1 from public.sites where id=site and active for share;
        if not found then raise exception 'invalid site' using errcode='P0422'; end if;
        insert into public.site_memberships values(target,site);
      end loop;
    end if;
    meta:=meta||jsonb_build_object('priorSites',before_sites,'role',intended,'sites',p_body->'scope');
  end if;
  return private.record_write(p_actor,'account',p_body,'profile',target,revision,meta);
end $$;

-- A reset or password change blocks business access before the provider call.
-- If the provider outcome is uncertain, only a new admin reset can release it.
create function public.password_begin(p_actor uuid,p_session uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare revision integer;
begin
  perform pg_advisory_xact_lock(190172,2);
  perform private.require_actor(p_actor,p_session,true);
  update public.profiles set credential_lock=clock_timestamp(),version=version+1
    where id=p_actor returning version into revision;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id)
    values(p_actor,'password.begin','profile',p_actor);
  return jsonb_build_object('version',revision);
end $$;

create function public.password_finish(p_actor uuid,p_session uuid,p_target uuid,p_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare is_reset boolean:=p_actor<>p_target;
begin
  perform pg_advisory_xact_lock(190172,2);
  if is_reset then
    if private.require_actor(p_actor,p_session)<>'admin' then
      raise exception 'access denied' using errcode='42501';
    end if;
  end if;
  -- The caller's password update can invalidate their previous Auth session.
  -- The service-only handler verified identity before password_begin.
  update public.profiles set credential_lock=null,must_change_password=is_reset,
    valid_after=clock_timestamp(),version=version+1
    where id=p_target and active and must_change_password and credential_lock is not null and version=p_version;
  if not found then raise exception 'stale change' using errcode='PT409'; end if;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id)
    values(p_actor,case when is_reset then 'password.reset' else 'password.changed' end,'profile',p_target);
  return jsonb_build_object('mustChangePassword',is_reset);
end $$;

-- Never delete a fleet record. Keep previous values and actor in the audit trail.
create function public.fleet_mutate(p_actor uuid,p_session uuid,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  kind text:=p_body->>'entity'; cmd text:=p_body->>'action';
  d jsonb:=p_body->'data'; target uuid:=(p_body->>'id')::uuid;
  expected integer:=(p_body->>'version')::int; prior jsonb; previous jsonb;
  enabled boolean:=(d->>'active')::boolean;
  starts date:=(d->>'activeFrom')::date; ends date:=(d->>'activeUntil')::date;
  site uuid:=(d->>'siteId')::uuid; v uuid:=(d->>'vehicleId')::uuid;
  supervisor uuid:=(d->>'supervisorId')::uuid; revision integer;
  today date:=private.colombo_today();
begin
  perform pg_advisory_xact_lock(190172,2);
  if private.require_actor(p_actor,p_session) not in ('admin','senior') then
    raise exception 'access denied' using errcode='42501';
  end if;
  previous:=private.replay(p_actor,'fleet',p_body);
  if previous is not null then return previous; end if;
  if kind not in ('sites','vehicles','drivers','assignments') or cmd not in ('create','update','cancel') then
    raise exception 'invalid action' using errcode='P0422';
  end if;
  if cmd='create' then
    target:=gen_random_uuid();
  else
    execute format('select to_jsonb(t) from public.%I t where id=$1 for update',kind) into prior using target;
    if prior is null or (prior->>'version')::integer is distinct from expected then
      raise exception 'stale version' using errcode='PT409';
    end if;
  end if;
  if cmd='cancel' then
    if kind<>'assignments' then raise exception 'invalid action' using errcode='P0422'; end if;
    update public.assignments set cancelled_at=clock_timestamp(),version=version+1
      where id=target and cancelled_at is null and (valid_until is null or valid_until>=today)
      returning version into revision;
  elsif kind='assignments' then
    if cmd='create' then
      starts:=(d->>'validFrom')::date;
      if starts<today then raise exception 'backdated assignment' using errcode='P0422'; end if;
    else
      starts:=(prior->>'valid_from')::date;
      supervisor:=(prior->>'supervisor_id')::uuid;
      v:=(prior->>'vehicle_id')::uuid;
      if prior->>'cancelled_at' is not null or (prior->>'valid_until')::date<today then
        raise exception 'historical assignment' using errcode='P0422';
      end if;
    end if;
    ends:=(d->>'validUntil')::date;
    if ends<greatest(starts,today) then raise exception 'invalid assignment dates' using errcode='P0422'; end if;
    perform 1 from public.vehicles a join public.sites s on s.id=a.site_id
      where a.id=v and a.active and s.active and starts>=greatest(a.active_from,s.active_from)
      and (a.active_until is null or coalesce(ends,'infinity'::date)<=a.active_until)
      and (s.active_until is null or coalesce(ends,'infinity'::date)<=s.active_until) for share of a,s;
    if not found then raise exception 'invalid vehicle dates' using errcode='P0422'; end if;
    perform 1 from public.profiles where id=supervisor and role='supervisor' and active for share;
    if not found then raise exception 'invalid supervisor' using errcode='P0422'; end if;
    if exists(select from public.assignments a where a.vehicle_id=v and a.id<>target
      and a.cancelled_at is null and daterange(a.valid_from,a.valid_until,'[]') && daterange(starts,ends,'[]')) then
      raise exception 'overlapping assignment' using errcode='23P01';
    end if;
    if cmd='create' then
      insert into public.assignments(id,vehicle_id,supervisor_id,valid_from,valid_until)
        values(target,v,supervisor,starts,ends) returning version into revision;
    else
      update public.assignments set valid_until=ends,version=version+1 where id=target returning version into revision;
    end if;
  else
    if kind in ('drivers','vehicles') then
      perform 1 from public.sites where id=site and (not enabled or active) for share;
      if not found then raise exception 'invalid site' using errcode='P0422'; end if;
    end if;
    if kind='vehicles' and cmd='update' and exists (
      select from public.assignments where vehicle_id=target and cancelled_at is null
        and (valid_until is null or valid_until>=today)
        and (not enabled or site<>(prior->>'site_id')::uuid or starts>valid_from
          or ends<coalesce(valid_until,'infinity'::date))
    ) then raise exception 'close assignments first' using errcode='P0409'; end if;
    if kind='sites' then
      if cmd='create' then
        insert into public.sites(id,name,active,active_from,active_until)
          values(target,d->>'name',enabled,starts,ends) returning version into revision;
      else
        update public.sites set name=d->>'name',active=enabled,active_from=starts,active_until=ends,
          version=version+1 where id=target returning version into revision;
      end if;
    elsif kind='vehicles' then
      if cmd='create' then
        insert into public.vehicles(id,registration,category,site_id,active,active_from,active_until)
          values(target,upper(btrim(d->>'registration')),'road',site,enabled,starts,ends) returning version into revision;
      else
        update public.vehicles set registration=upper(btrim(d->>'registration')),site_id=site,
          active=enabled,active_from=starts,active_until=ends,version=version+1 where id=target returning version into revision;
      end if;
    elsif kind='drivers' then
      if cmd='create' then
        insert into public.drivers(id,employee_code,display_name,site_id,active,active_from,active_until)
          values(target,d->>'employeeCode',d->>'displayName',site,enabled,starts,ends) returning version into revision;
      else
        update public.drivers set display_name=d->>'displayName',employee_code=d->>'employeeCode',
          site_id=site,active=enabled,active_from=starts,active_until=ends,version=version+1
          where id=target returning version into revision;
      end if;
    end if;
  end if;
  if revision is null then raise exception 'invalid change' using errcode='P0422'; end if;
  return private.record_write(p_actor,'fleet',p_body,kind,target,revision,
    jsonb_build_object('before',prior,'change',d));
end $$;

create function public.account_remediation(p_actor uuid,p_target uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_reason not in ('provision','disable','reset','change-password') then
    raise exception 'invalid reason' using errcode='P0422';
  end if;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(p_actor,'account.remediation','profile',p_target,jsonb_build_object('operation',p_reason));
end $$;

create function private.protect_audit() returns trigger language plpgsql set search_path='' as $$
begin
  raise exception 'immutable audit' using errcode='23514';
end $$;
create trigger preserve_audit before update or delete on public.audit_logs
  for each row execute function private.protect_audit();

revoke all on function private.require_actor(uuid,uuid,boolean),private.replay(uuid,text,jsonb),
  private.record_write(uuid,text,jsonb,text,uuid,integer,jsonb),private.protect_audit()
  from public,anon,authenticated;
revoke all on function public.staff_context(uuid,uuid,text),public.begin_provision(uuid,uuid,jsonb),
  public.admin_change_scope(uuid,uuid,jsonb),
  public.fleet_mutate(uuid,uuid,jsonb),public.password_begin(uuid,uuid),
  public.password_finish(uuid,uuid,uuid,integer),public.account_remediation(uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function public.staff_context(uuid,uuid,text),public.begin_provision(uuid,uuid,jsonb),
  public.admin_change_scope(uuid,uuid,jsonb),
  public.fleet_mutate(uuid,uuid,jsonb),public.password_begin(uuid,uuid),
  public.password_finish(uuid,uuid,uuid,integer),public.account_remediation(uuid,uuid,text)
  to service_role;
commit;
