begin;

-- Dual Email / Employee ID login support and pre-auth rate limiting.
-- Employees may have an email, an Employee ID (employee_code), or both.
-- Email-less accounts receive a non-routable @auth.seascape.invalid Auth identity
-- managed strictly server-side; users sign in with their Employee ID.

alter table public.profiles
  add column employee_code text
    check (
      employee_code is null
      or (
        employee_code = upper(btrim(employee_code))
        and length(employee_code) between 2 and 64
        and employee_code ~ '^[A-Z0-9][A-Z0-9._/-]*$'
      )
    );

create unique index profiles_employee_code_uq
  on public.profiles(employee_code)
  where employee_code is not null;

-- Preserve column-level select privileges established in 0002_authorization.sql.
grant select(employee_code) on public.profiles to authenticated;

create table private.login_limits (
  bucket text primary key,
  started timestamptz not null,
  attempts int not null check (attempts > 0)
);
alter table private.login_limits enable row level security;
revoke all on private.login_limits from public, anon, authenticated, service_role;

-- Service-only Employee ID login resolver with bounded IP and code rate limits.
create function public.resolve_employee_login(
  p_employee_code text,
  p_client_hash text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ip_key text;
  code text;
  ip_attempts int;
  code_attempts int;
  resolved_email text;
begin
  if length(btrim(coalesce(p_client_hash, ''))) not between 8 and 128 then
    raise exception 'invalid client' using errcode = 'P0422';
  end if;

  delete from private.login_limits where started < now() - interval '5 minutes';

  ip_key := 'ip:' || btrim(p_client_hash);
  insert into private.login_limits as lim(bucket, started, attempts)
    values (ip_key, now(), 1)
    on conflict (bucket) do update set
      started = case
        when lim.started < now() - interval '1 minute' then now()
        else lim.started
      end,
      attempts = case
        when lim.started < now() - interval '1 minute' then 1
        else lim.attempts + 1
      end
    returning attempts into ip_attempts;
  if ip_attempts > 30 then
    raise exception 'rate limited' using errcode = 'P0429';
  end if;

  code := nullif(upper(btrim(coalesce(p_employee_code, ''))), '');
  if code is null
     or length(code) not between 2 and 64
     or code !~ '^[A-Z0-9][A-Z0-9._/-]*$' then
    return jsonb_build_object('email', null);
  end if;

  insert into private.login_limits as lim(bucket, started, attempts)
    values ('code:' || code, now(), 1)
    on conflict (bucket) do update set
      started = case
        when lim.started < now() - interval '1 minute' then now()
        else lim.started
      end,
      attempts = case
        when lim.started < now() - interval '1 minute' then 1
        else lim.attempts + 1
      end
    returning attempts into code_attempts;
  if code_attempts > 8 then
    raise exception 'rate limited' using errcode = 'P0429';
  end if;

  select u.email into resolved_email
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.employee_code = code
    and p.active
    and p.credential_lock is null
  limit 1;

  return jsonb_build_object('email', resolved_email);
end $$;

-- Check employeeCode uniqueness before creating an Auth identity.
create or replace function public.begin_provision(p_actor uuid, p_session uuid, p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  previous jsonb;
  emp_code text;
begin
  perform pg_advisory_xact_lock(190172, 2);
  if private.require_actor(p_actor, p_session) <> 'admin' or p_body->>'action' <> 'create' then
    raise exception 'access denied' using errcode = '42501';
  end if;
  emp_code := nullif(upper(btrim(p_body->>'employeeCode')), '');
  if not exists (
    select 1 from private.request_keys
    where actor_id = p_actor
      and operation = 'account'
      and idempotency_key = (p_body->>'idempotencyKey')::uuid
  ) and emp_code is not null then
    if length(emp_code) not between 2 and 64
       or emp_code !~ '^[A-Z0-9][A-Z0-9._/-]*$' then
      raise exception 'invalid employee code' using errcode = 'P0422';
    end if;
    if exists (select 1 from public.profiles where employee_code = emp_code) then
      raise exception 'employee code exists' using errcode = '23505';
    end if;
  end if;
  previous := private.replay(p_actor, 'account', p_body);
  if previous is not null then return previous; end if;
  return jsonb_build_object('reserved', true);
end $$;

-- Store and update employee_code while preventing lockout of email-less accounts.
create or replace function public.admin_change_scope(p_actor uuid, p_session uuid, p_body jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cmd text := p_body->>'action';
  target uuid := (p_body->>'userId')::uuid;
  intended public.app_role := (p_body->>'role')::public.app_role;
  current_profile public.profiles%rowtype;
  previous jsonb;
  site uuid;
  revision integer;
  before_sites jsonb;
  meta jsonb := '{}';
  emp_code text;
begin
  perform pg_advisory_xact_lock(190172, 2);
  if private.require_actor(p_actor, p_session) <> 'admin' or target = p_actor then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if cmd = 'create' then
    perform 1 from private.request_keys
    where actor_id = p_actor
      and operation = 'account'
      and idempotency_key = (p_body->>'idempotencyKey')::uuid
      and result is null
      and request_hash = encode(sha256(convert_to((p_body - 'userId')::text, 'UTF8')), 'hex')
    for update;
    if not found then raise exception 'missing reservation' using errcode = 'PT409'; end if;
    emp_code := nullif(upper(btrim(p_body->>'employeeCode')), '');
    insert into public.profiles(id, display_name, role, employee_code)
      values (target, p_body->>'displayName', intended, emp_code)
      returning version into revision;
    if emp_code is not null then
      meta := meta || jsonb_build_object('employeeCode', emp_code);
    end if;
  else
    previous := private.replay(p_actor, 'account', p_body);
    if previous is not null then return previous; end if;
    select * into current_profile from public.profiles where id = target and active for update;
    if not found or current_profile.version is distinct from (p_body->>'version')::integer then
      raise exception 'stale profile' using errcode = 'PT409';
    end if;
    if current_profile.role = 'admin' and not exists (
      select from public.profiles
      where id <> target and active and role = 'admin' and not must_change_password
    ) then
      raise exception 'last administrator' using errcode = '42501';
    end if;
    if cmd = 'reset' then
      if current_profile.credential_lock > now() - interval '2 minutes' then
        raise exception 'busy' using errcode = 'PT409';
      end if;
      update public.profiles
        set must_change_password = true, credential_lock = clock_timestamp(), version = version + 1
        where id = target returning version into revision;
    elsif cmd = 'disable' then
      update public.profiles
        set active = false, version = version + 1
        where id = target returning version into revision;
    elsif cmd = 'change-role' and current_profile.credential_lock is null then
      if intended <> 'supervisor' and exists (
        select from public.assignments
        where supervisor_id = target and cancelled_at is null
          and (valid_until is null or valid_until >= private.colombo_today())
      ) then
        raise exception 'end assignments first' using errcode = 'P0409';
      end if;
      if p_body ? 'employeeCode' then
        emp_code := nullif(upper(btrim(p_body->>'employeeCode')), '');
      else
        emp_code := current_profile.employee_code;
      end if;
      if emp_code is null and exists (
        select 1 from auth.users u
        where u.id = target
          and (u.email is null or u.email like '%@auth.seascape.invalid')
      ) then
        raise exception 'employee ID required for account without email' using errcode = 'P0422';
      end if;
      update public.profiles
        set role = intended, employee_code = emp_code, version = version + 1
        where id = target returning version into revision;
      meta := meta || jsonb_build_object(
        'priorEmployeeCode', current_profile.employee_code,
        'employeeCode', emp_code
      );
    else
      raise exception 'invalid action' using errcode = 'P0422';
    end if;
    meta := meta || jsonb_build_object('priorRole', current_profile.role);
  end if;
  if cmd in ('create', 'change-role', 'disable') then
    select coalesce(jsonb_agg(site_id), '[]') into before_sites
      from public.site_memberships where profile_id = target;
    delete from public.site_memberships where profile_id = target;
    if cmd <> 'disable' then
      if (intended = 'junior') is distinct from (jsonb_array_length(p_body->'scope') > 0) then
        raise exception 'invalid scope' using errcode = 'P0422';
      end if;
      for site in select value::uuid from jsonb_array_elements_text(p_body->'scope') loop
        perform 1 from public.sites where id = site and active for share;
        if not found then raise exception 'invalid site' using errcode = 'P0422'; end if;
        insert into public.site_memberships values (target, site);
      end loop;
    end if;
    meta := meta || jsonb_build_object(
      'priorSites', before_sites,
      'role', intended,
      'sites', p_body->'scope'
    );
  end if;
  return private.record_write(p_actor, 'account', p_body, 'profile', target, revision, meta);
end $$;

revoke all on function public.resolve_employee_login(text, text),
  public.begin_provision(uuid, uuid, jsonb),
  public.admin_change_scope(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.resolve_employee_login(text, text),
  public.begin_provision(uuid, uuid, jsonb),
  public.admin_change_scope(uuid, uuid, jsonb)
  to service_role;

commit;
