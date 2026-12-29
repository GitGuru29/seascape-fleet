begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(29);

-- Each assertion uses a non-service role and session-backed authenticated claims.
create function pg_temp.uid(n int) returns uuid language sql immutable as $$
  select ('70000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid;
$$;
insert into auth.users(id) select pg_temp.uid(n) from generate_series(1,7) n;
insert into auth.sessions(id,user_id,created_at,updated_at)
  select pg_temp.uid(100+n),pg_temp.uid(n),now(),now() from generate_series(1,7) n;
insert into public.profiles(id,role,display_name,active,must_change_password)
  select pg_temp.uid(n),r::public.app_role,'Fixture '||n,n<>6,n=7
  from (values(1,'supervisor'),(2,'supervisor'),(3,'junior'),(4,'senior'),
    (5,'admin'),(6,'supervisor'),(7,'supervisor')) fixture(n,r);
insert into public.sites(id,name) values (pg_temp.uid(11),'Fixture A'),(pg_temp.uid(12),'Fixture B');
insert into public.site_memberships values (pg_temp.uid(3),pg_temp.uid(11));
insert into public.vehicles(id,registration,category,site_id) values
  (pg_temp.uid(21),'FIXTURE-A','road',pg_temp.uid(11)),
  (pg_temp.uid(22),'FIXTURE-B','road',pg_temp.uid(12)),
  (pg_temp.uid(23),'FIXTURE-C','road',pg_temp.uid(11));
insert into public.assignments(vehicle_id,supervisor_id,valid_from)
  select pg_temp.uid(20+n),pg_temp.uid(n),private.colombo_today() from generate_series(1,2) n;
insert into public.checklist_templates(id,code,version,category,title,published_at,demo_only)
  values(pg_temp.uid(30),'fixture',1,'road','Test',null,true);
insert into public.checklist_items(template_id,item_code,section,label_en,sort_order)
  values(pg_temp.uid(30),'fixture','Fixture','Test',1);
update public.checklist_templates set published_at=now() where id=pg_temp.uid(30);
insert into public.inspections(id,vehicle_id,site_id,supervisor_id,template_id,inspection_date,
    vehicle_registration_snapshot,site_name_snapshot,supervisor_name_snapshot,
    state,attested,reference,submitted_at)
  select pg_temp.uid(40+n),pg_temp.uid(20+v),pg_temp.uid(10+v),pg_temp.uid(v),pg_temp.uid(30),
    private.colombo_today(),'FIXTURE','Fixture site','Test',state::public.inspection_state,
    state='submitted',case when state='submitted' then 'FIXTURE-'||n end,
    case when state='submitted' then now() end
  from (values(1,1,'submitted'),(2,2,'submitted'),(3,1,'draft'),(4,2,'draft')) fixture(n,v,state);

-- Switch roles for the actual query. Keep pgTAP and extension privileges with the runner.
create function pg_temp.visible(n integer,query_text text) returns int
language plpgsql security invoker as $$
declare total int;
begin
  perform set_config('request.jwt.claims',jsonb_build_object(
    'role','authenticated','sub',pg_temp.uid(n),'session_id',pg_temp.uid(100+n))::text,true);
  set local role authenticated;
  execute query_text into total;
  reset role;
  return total;
end $$;
select is(pg_temp.visible(1,'select count(*) from public.vehicles'),1,'T04 assigned vehicle only');
select is(pg_temp.visible(1,$$select count(*) from public.vehicles where registration='FIXTURE-B'$$),0,'T04 vehicle B hidden');
select is(pg_temp.visible(2,'select count(*) from public.sites'),1,'T04 own site only');
select is(pg_temp.visible(1,'select count(*) from public.inspections'),2,'T04 own draft and submission');
select is(pg_temp.visible(3,'select count(*) from public.inspections'),1,'T05 junior sees one site, no drafts');
select is(pg_temp.visible(3,$$select count(*) from public.inspections where reference='FIXTURE-2'$$),0,'T05 site B hidden');
select is(pg_temp.visible(4,$$select count(*) from public.inspections where reference like 'FIXTURE-%'$$),2,'T06 senior sees both sites');
select is(pg_temp.visible(4,$$select count(*) from public.inspections where state='draft'$$),0,'T06 no senior drafts');
select is(pg_temp.visible(5,$$select count(*) from public.inspections where state='draft'$$),0,'T06 no admin drafts');
select is(pg_temp.visible(6,'select count(id) from public.profiles'),0,'T03 disabled profile hidden');
select is(pg_temp.visible(7,'select count(id) from public.profiles'),1,'T03 pending self only');
select is(pg_temp.visible(7,'select count(*) from public.vehicles'),0,'T03 pending no vehicles');
select ok(not has_function_privilege('authenticated','public.fleet_mutate(uuid,uuid,jsonb)','execute'),'T02 direct staff RPC blocked');
select ok(not has_function_privilege('anon','public.admin_change_scope(uuid,uuid,jsonb)','execute'),'T02 anonymous scope changes blocked');
select throws_ok($$select public.staff_context(pg_temp.uid(7),pg_temp.uid(107),'fleet-mutate')$$,'42501',null,'T03 pending cannot mutate');
select throws_ok($$select public.staff_context(pg_temp.uid(1),pg_temp.uid(101),'fleet-mutate')$$,'42501',null,'T04 supervisor cannot mutate fleet');
select throws_ok($$select public.admin_change_scope(pg_temp.uid(5),pg_temp.uid(105),
 jsonb_build_object('action','disable','userId',pg_temp.uid(5),'version',1,'idempotencyKey',pg_temp.uid(80)))$$,
 '42501',null,'T02 cannot disable the only admin');
select throws_ok($$select public.fleet_mutate(pg_temp.uid(5),pg_temp.uid(105),
 jsonb_build_object('action','create','entity','assignments','idempotencyKey',pg_temp.uid(81),
 'data',jsonb_build_object('supervisorId',pg_temp.uid(2),'vehicleId',pg_temp.uid(21),'validFrom',private.colombo_today())))$$,
 '23P01',null,'No overlapping vehicle assignment');
update public.assignments set cancelled_at=clock_timestamp() where supervisor_id=pg_temp.uid(1);
select is(pg_temp.visible(1,'select count(*) from public.inspections'),1,'Own submitted history survives reassignment');
update public.vehicles set site_id=pg_temp.uid(12) where id=pg_temp.uid(21);
select is(pg_temp.visible(3,'select count(*) from public.inspections'),1,'T05 historical site survives transfer');
delete from auth.sessions where id=pg_temp.uid(103);
select is(pg_temp.visible(3,'select count(*) from public.inspections'),0,'T01 revoked session immediately blocked');
select throws_ok($$select public.staff_context(pg_temp.uid(3),pg_temp.uid(103),'admin-users')$$,'42501',null,'T01 revoked session cannot mutate');
-- Provisioning reserves the key before the provider call and commits the profile once.
insert into auth.users(id) values (pg_temp.uid(8));
create function pg_temp.new_profile() returns jsonb language sql as $$
  select jsonb_build_object('action','create','role','supervisor','scope','[]'::jsonb,
    'displayName','Fixture 8','idempotencyKey',pg_temp.uid(82),'emailDigest','fixture');
$$;
select ok(not has_function_privilege('authenticated','public.begin_provision(uuid,uuid,jsonb)','execute'),
  'T02 cannot reserve provisioning key from client');
select throws_ok($$select public.begin_provision(pg_temp.uid(4),pg_temp.uid(104),pg_temp.new_profile())$$,
 '42501',null,'T02 senior cannot provision');
select is(public.begin_provision(pg_temp.uid(5),pg_temp.uid(105),pg_temp.new_profile())->>'reserved','true',
 'T02 admin can reserve one identity');
select throws_ok($$select public.begin_provision(pg_temp.uid(5),pg_temp.uid(105),pg_temp.new_profile())$$,
 'PT409',null,'Provisioning in progress cannot be started twice');
select is(public.admin_change_scope(pg_temp.uid(5),pg_temp.uid(105),
 pg_temp.new_profile()||jsonb_build_object('userId',pg_temp.uid(8)))->>'id',pg_temp.uid(8)::text,
 'Reserved profile created');
select is(public.begin_provision(pg_temp.uid(5),pg_temp.uid(105),pg_temp.new_profile())->>'replayed','true',
 'Completed reservation returns a replay marker');
select throws_ok($$select public.begin_provision(pg_temp.uid(5),pg_temp.uid(105),
 pg_temp.new_profile()||jsonb_build_object('emailDigest','changed'))$$,'PT409',null,'Reject key reuse for different identity');
select * from finish();
rollback;
