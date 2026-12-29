begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(56);
create function pg_temp.key(n int) returns uuid language sql immutable as $$
  select ('30000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
-- Only this rollback transaction activates a provisional template.
do $$ begin perform private.install_road_demo(); end $$;
insert into auth.users(id) select pg_temp.key(n) from generate_series(1,5) n;
insert into auth.sessions(id,user_id,created_at,updated_at)
  select pg_temp.key(100+n),pg_temp.key(n),now(),now() from generate_series(1,5) n;
insert into public.profiles(id,role,display_name,must_change_password)
  select pg_temp.key(n),r::public.app_role,'Test user '||n,false
  from (values(1,'supervisor'),(2,'supervisor'),(3,'junior'),(4,'senior'),(5,'admin')) a(n,r);
insert into public.sites(id,name) values (pg_temp.key(10),'Inspection site A'),(pg_temp.key(11),'Inspection site B');
insert into public.site_memberships values(pg_temp.key(3),pg_temp.key(11));
insert into public.vehicles(id,site_id,category,registration)
  select pg_temp.key(n),pg_temp.key(10),'road','FIXTURE-INS-'||n from generate_series(20,21) n;
insert into public.drivers(id,site_id,employee_code,display_name) values
  (pg_temp.key(30),pg_temp.key(10),'INS-T1','Driver A'),(pg_temp.key(31),pg_temp.key(11),'INS-T2','Driver B');
insert into public.assignments(vehicle_id,supervisor_id,valid_from)
  select pg_temp.key(n),pg_temp.key(1),private.colombo_today() from generate_series(20,21) n;

create function pg_temp.start_draft(d int, v int default 20, a int default 1)
returns jsonb language sql as $$
  select public.create_draft(pg_temp.key(a),pg_temp.key(100+a),jsonb_build_object(
    'vehicleId',pg_temp.key(v),'clientDraftId',pg_temp.key(d),'action','create'));
$$;
create function pg_temp.save_form(d int, ver int, changed jsonb default '{}')
returns jsonb language sql as $$
  select public.save_draft(pg_temp.key(1),pg_temp.key(101),jsonb_build_object(
    'id',pg_temp.key(d),'expectedVersion',ver,
    'header',jsonb_build_object('driverId',pg_temp.key(30),'attested',true,'mileageKm',0,'additionalRemarks','Original'),
    'answers',(select jsonb_agg(jsonb_build_object('itemId',k.id,'answer',case when k.sort_order=1 then 'defect' else 'ok' end,
       'remarks',case when k.sort_order=1 then 'Fixture dent' else '' end) order by k.sort_order)
       from public.checklist_items k join public.inspections i on i.template_id=k.template_id where i.id=pg_temp.key(d)))||changed);
$$;
create function pg_temp.submit_form(d int,ver int)
returns jsonb language sql as $$
  select public.finalize_inspection(pg_temp.key(1),pg_temp.key(101),jsonb_build_object(
    'draftId',pg_temp.key(d),'expectedVersion',ver));
$$;
select ok(not has_function_privilege('authenticated','public.save_draft(uuid,uuid,jsonb)','execute'),'No client RPC');
select ok(not has_function_privilege('anon','public.finalize_inspection(uuid,uuid,jsonb)','execute'),'No anonymous submission');
select is((select count(*)::int from public.checklist_items k join public.category_templates t on t.template_id=k.template_id
  where t.category='road'),27,'All 27 provisional road items');
select throws_ok($$select pg_temp.start_draft(40,20,2)$$,'42501',null,'T04 cannot draft another vehicle');
select is(pg_temp.start_draft(40)->>'draftVersion','1','New blank draft');
select is(pg_temp.start_draft(40)->>'id',pg_temp.key(40)::text,'Draft creation replay');
select throws_ok($$select pg_temp.start_draft(40,21)$$,'40001',null,'Reject changed draft key');
select throws_ok($$select pg_temp.save_form(40,1,jsonb_build_object('header',
  jsonb_build_object('driverId',pg_temp.key(31),'attested',true)))$$,'P0422',null,'Reject cross-site driver');
select is(pg_temp.save_form(40,1,'{"answers":[]}')->>'draftVersion','2','Partial draft');
select is(pg_temp.save_form(40,1,'{"answers":[]}')->>'draftVersion','2','Replay lost save response');
select throws_ok($$select pg_temp.submit_form(40,2)$$,'P0422',null,'T07 required answers');
select throws_ok($$select pg_temp.save_form(40,2,jsonb_build_object('answers',jsonb_build_array(
  jsonb_build_object('itemId',pg_temp.key(90),'answer','ok'))))$$,'P0422',null,'T07 unknown item');
select throws_ok($$select pg_temp.save_form(40,2,jsonb_build_object('answers',jsonb_build_array(
  jsonb_build_object('itemId',(select id from public.checklist_items where sort_order=1 limit 1),'answer','defect','remarks',' '))))$$,
  '23514',null,'T08 defect requires remark');
select is(pg_temp.save_form(40,2)->>'draftVersion','3','Invalid writes rolled back');
select throws_ok($$select pg_temp.save_form(40,2,'{"answers":[]}')$$,'40001',null,'T09 stale save');
select throws_ok($$select pg_temp.submit_form(40,2)$$,'40001',null,'T09 stale submit');
insert into public.inspection_photos(id,inspection_id,template_id,status)
  select pg_temp.key(55),id,template_id,'reserved' from public.inspections where id=pg_temp.key(40);
select throws_ok($$select pg_temp.submit_form(40,3)$$,'P0423',null,'Unfinished upload blocks submission');
update public.inspection_photos set status='removed' where id=pg_temp.key(55);
select is(pg_temp.start_draft(41)->>'draftVersion','1','A second independent draft');
select is(pg_temp.save_form(41,1)->>'draftVersion','2','Competing inspection completed');
select is(pg_temp.submit_form(40,3)->>'syncStatus','pending','T10 one committed receipt');
select is(pg_temp.submit_form(40,3)->>'reference',(select reference from public.inspections where id=pg_temp.key(40)),
  'T12 same receipt after lost response');
select throws_ok($$select pg_temp.submit_form(41,2)$$,'P0408',null,'T11 only one daily submission');
select is((select count(*)::int from public.sync_jobs where inspection_id=pg_temp.key(40)),1,'One sync job');
select is((select count(*)::int from public.defects where inspection_id=pg_temp.key(40)),1,'One defect');
select is((select count(*)::int from public.audit_logs where entity_id=pg_temp.key(40) and action='inspection.submit'),1,'One audit row');
select throws_ok($$update public.inspections set mileage_km=123 where id=pg_temp.key(40)$$,'23514',null,'T16 locked header');
select throws_ok($$delete from public.inspections where id=pg_temp.key(40)$$,'23514',null,'T16 no delete');
select throws_ok($$delete from public.inspection_responses where inspection_id=pg_temp.key(40)$$,'23514',null,'T16 no answer delete');
select throws_ok($$update public.inspection_responses set remarks='x' where inspection_id=pg_temp.key(40)$$,'23514',null,'T16 no edit');
select throws_ok($$update public.inspection_photos set status='reserved' where id=pg_temp.key(55)$$,'23514',null,'T16 locked photo');
select throws_ok($$insert into public.inspection_photos(inspection_id,template_id)
  select id,template_id from public.inspections where id=pg_temp.key(40)$$,'23514',null,'T16 no photo insert');
select throws_ok($$update public.inspection_photos set inspection_id=pg_temp.key(41) where id=pg_temp.key(55)$$,'23514',null,'T16 no reparenting');
select throws_ok($$update public.checklist_templates set title='x' where code='demo-road'$$,'23514',null,'T17 published template locked');
select throws_ok($$insert into public.checklist_items(template_id,sort_order,item_code,section,label_en)
  select template_id,80,'x','x','x' from public.inspections where id=pg_temp.key(40)$$,'23514',null,'T17 no item insert');
select throws_ok($$update public.checklist_items set label_en='x' where item_code='gen.exterior'$$,'23514',null,'T17 no item change');
select throws_ok($$delete from public.checklist_items where item_code='gen.exterior'$$,'23514',null,'T17 no item delete');

create function pg_temp.publish_second() returns jsonb language sql as $$
 select public.publish_template(pg_temp.key(5),pg_temp.key(105),
 '{"basedOnVersion":1,"code":"demo-road","category":"road","title":"Fixture 2",
   "items":[{"code":"gen.exterior","section":"General","labelEn":"Changed","labelSi":null,
   "allowNa":false,"required":true,"photoRequiredOnDefect":true}]}'::jsonb);
$$;
select is(pg_temp.publish_second()->>'version','2','T17 new version');
select throws_ok($$select pg_temp.publish_second()$$,'40001',null,'Stale publication blocked');
select is((select k.label_en from public.inspections i join public.checklist_items k on k.template_id=i.template_id
 where i.id=pg_temp.key(40) and k.item_code='gen.exterior'),'Exterior','T17 original wording preserved');
select is(pg_temp.start_draft(42,21)->>'draftVersion','1','New vehicle on v2');
select throws_ok($$select pg_temp.save_form(42,1,jsonb_build_object('answers',jsonb_build_array(jsonb_build_object('itemId',
  (select k.id from public.checklist_items k join public.inspections i on i.template_id=k.template_id
   where i.id=pg_temp.key(42)),'answer','na'))))$$,'P0422',null,'T07 forbidden N/A');
select is(pg_temp.save_form(42,1)->>'draftVersion','2','V2 defect');
select throws_ok($$select pg_temp.submit_form(42,2)$$,'P0423',null,'T08 required item evidence missing');

create function pg_temp.review(a int, state text) returns jsonb language sql as $$
 select public.review_defect(pg_temp.key(a),pg_temp.key(a+100),jsonb_build_object(
   'defectId',(select id from public.defects where inspection_id=pg_temp.key(40)),
   'newState',state,'note','Reviewed','idempotencyKey',pg_temp.key(70)));
$$;
select throws_ok($$select pg_temp.review(1,'under_review')$$,'42501',null,'T18 no supervisor update');
select throws_ok($$select pg_temp.review(3,'under_review')$$,'42501',null,'T18 wrong site');
select throws_ok($$select pg_temp.review(4,'closed')$$,'P0422',null,'T18 cannot skip review');
insert into public.site_memberships values(pg_temp.key(3),pg_temp.key(10));
select is(pg_temp.review(3,'under_review')->>'state','under_review','T18 junior site review');
select is(pg_temp.review(3,'under_review')->>'replayed','true','T18 retry stable');
select throws_ok($$delete from public.defect_events where actor_id=pg_temp.key(3)$$,'23514',null,'T18 permanent event');
create function pg_temp.correct(a int) returns jsonb language sql as $$
 select public.append_correction(pg_temp.key(a),pg_temp.key(a+100),jsonb_build_object(
  'inspectionId',pg_temp.key(40),'reason','Fixture','correction',jsonb_build_object('additionalRemarks','Clarification'),
  'idempotencyKey',pg_temp.key(71)));
$$;
select throws_ok($$select pg_temp.correct(5)$$,'42501',null,'T19 senior only for provisional A17');
select ok(pg_temp.correct(4)->>'correctionId' is not null,'T19 correction');
select is(pg_temp.correct(4)->>'replayed','true','T19 replay');
select is((select additional_remarks from public.inspections where id=pg_temp.key(40)),'Original','T19 original retained');
select throws_ok($$update public.inspection_corrections set reason='x' where inspection_id=pg_temp.key(40)$$,'23514',null,'T19 append only');
select is((select count(*)::int from public.sync_jobs where inspection_id=pg_temp.key(40)),3,'Each distinct event queued once');
update public.assignments set cancelled_at=now() where vehicle_id=pg_temp.key(21);
select throws_ok($$select pg_temp.save_form(42,2)$$,'42501',null,'T32 assignment revoked during draft');
select * from finish();
rollback;
