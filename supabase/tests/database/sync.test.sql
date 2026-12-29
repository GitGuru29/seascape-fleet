begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(54);
create function pg_temp.key(n int) returns uuid language sql immutable as $$
  select ('50000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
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
insert into private.integration_mode values('mock') on conflict(mode) do nothing;
create function pg_temp.photo(action text,extra jsonb default '{}',a int default 1)
returns jsonb language sql as $$
  select public.photo_mutate(pg_temp.key(a),pg_temp.key(100+a),action,jsonb_build_object(
    'draftId',pg_temp.key(40),'photoId',pg_temp.key(50),'mode','mock','mime','image/jpeg',
    'bytes',123,'sha256',repeat('a',64),'fileId','mock-file',
    'lease',(select upload_lease from public.inspection_photos where id=pg_temp.key(50)))||extra);
$$;
create function pg_temp.read_photo(a int,p int default null)
returns jsonb language sql as $$
  select public.evidence_read(pg_temp.key(a),pg_temp.key(100+a),pg_temp.key(40),pg_temp.key(p));
$$;
select ok(not has_function_privilege('authenticated','public.photo_mutate(uuid,uuid,text,jsonb)','execute'),'No direct writes');
select ok(not has_function_privilege('authenticated','public.evidence_read(uuid,uuid,uuid,uuid)','execute'),'No direct file metadata');
select ok(not has_function_privilege('anon','public.claim_sync_jobs(uuid,int,boolean,text)','execute'),'No direct worker access');
select throws_ok($$select public.claim_sync_jobs(pg_temp.key(9),1,false,'google')$$,'42501',null,'Provider cannot change');
select is(pg_temp.start_draft(40)->>'draftVersion','1','New inspection');
select is(pg_temp.save_form(40,1)->>'draftVersion','2','Answers saved');
select throws_ok($$select pg_temp.photo('reserve','{}',2)$$,'42501',null,'T13 different supervisor');
select throws_ok($$select pg_temp.photo('reserve',jsonb_build_object('itemId',pg_temp.key(99)))$$,'P0422',null,'T13 unknown item');
select throws_ok($$select pg_temp.photo('reserve','{"bytes":2097153}')$$,'23514',null,'T13 size cap');
select is(pg_temp.photo('reserve')->>'status','reserved','T14 reserved');
select throws_ok($$select pg_temp.photo('reserve')$$,'PT409',null,'T14 active upload lease');
select throws_ok($$select pg_temp.submit_form(40,2)$$,'P0423',null,'T14 reservation blocks submit');
select is(pg_temp.photo('bind')->>'fileId','mock-file','Bind the first generated ID');
select is(pg_temp.photo('bind','{"fileId":"mock-other"}')->>'fileId','mock-file','Second ID discarded');
select throws_ok($$select pg_temp.photo('complete','{"fileId":"mock-other"}')$$,'P0422',null,'Never complete under another ID');
select is(pg_temp.photo('fail')->>'photoId',pg_temp.key(50)::text,'Failed upload recorded');
select throws_ok($$select pg_temp.submit_form(40,2)$$,'P0423',null,'Failed upload blocks submit');
select throws_ok($$select pg_temp.photo('reserve',jsonb_build_object('sha256',repeat('b',64)))$$,'PT409',null,'T14 changed bytes');
select is(pg_temp.photo('reserve')->>'fileId','mock-file','T14 reuse preserved Drive ID');
select throws_ok($$select pg_temp.photo('recover')$$,'PT409',null,'T14 recovery respects active uploader');
update public.inspection_photos set upload_until=now()-interval '1 second' where id=pg_temp.key(50);
select is(pg_temp.photo('recover')->>'fileId','mock-file','T14 lost response resolved by original file ID');
select is(pg_temp.photo('complete')->>'photoId',pg_temp.key(50)::text,'Complete verified photo');
select is(pg_temp.photo('reserve')->>'status','ready','Ready replay');
select throws_ok($$select pg_temp.read_photo(2,50)$$,'42501',null,'T15 other supervisor cannot fetch');
select throws_ok($$select pg_temp.read_photo(4,50)$$,'42501',null,'T15 executive cannot fetch draft');
select is(pg_temp.photo('reserve',jsonb_build_object('photoId',pg_temp.key(51)))->>'status','reserved','Second upload');
update public.inspection_photos set upload_until=now()-interval '1 second',drive_file_id='mock-unused' where id=pg_temp.key(51);
select is(pg_temp.photo('remove',jsonb_build_object('photoId',pg_temp.key(51)))->>'removed','true','Remove expired reservation');
select ok(exists(select from private.orphan_review where photo_id=pg_temp.key(51)),'Removed file queued for review');
select ok(pg_temp.submit_form(40,2)->>'reference' is not null,'Submission independent of Google');
select throws_ok($$select pg_temp.photo('remove')$$,'PT409',null,'T16 immutable evidence');
select throws_ok($$select pg_temp.read_photo(3,50)$$,'42501',null,'T15 junior outside site denied');
select throws_ok($$select pg_temp.read_photo(4,51)$$,'42501',null,'T15 removed photo inaccessible');
select is(pg_temp.read_photo(4,50)->>'fileId','mock-file','Authorized single-file proxy can look up ID');
select ok(not (pg_temp.read_photo(4)->'photos'->0 ? 'fileId'),'List excludes Drive IDs');
select is(pg_temp.read_photo(4)->>'syncStatus','pending','Visible pending status');
create temporary table claims as select public.claim_sync_jobs(pg_temp.key(9),1,false,'mock')->'jobs'->0 as job;
create function pg_temp.packet() returns jsonb language sql as $$
  select public.sync_packet((job->>'id')::uuid,(job->>'token')::uuid) from claims;
$$;
create function pg_temp.settle() returns jsonb language sql as $$
  select public.settle_sync_job((job->>'id')::uuid,(job->>'token')::uuid,'done',0,null,false) from claims;
$$;
select is((select job->>'attempts' from claims),'1','T20 lease claimed');
select is(public.claim_sync_jobs(pg_temp.key(8),1,false,'mock')->'jobs','[]'::jsonb,'T20 no overlapping lease');
select is(jsonb_array_length(pg_temp.packet()->'rows'),29,'Summary, 27 answers and one photo');
select is(pg_temp.packet()->'rows'->28->>'tab','Evidence','Photo metadata mapped');
select ok(pg_temp.packet()::text not like '%mock-file%','No Drive ID in register');
select is((select count(*)::int from private.sheet_rows),29,'T21 stable row mappings after repeated packet');
select is(public.allocate_sheet_row(to_char(private.colombo_today(),'YYYY'),'Inspections',pg_temp.key(40)::text),2,'T21 stable first row');
update public.sync_jobs set locked_until=now()-interval '1 second' where inspection_id=pg_temp.key(40);
select is(pg_temp.settle()->>'accepted','false','T20 expired token refused');
select throws_ok($$select pg_temp.packet()$$,'PT409',null,'T20 expired lease cannot read packet');
create temporary table reclaimed as select public.claim_sync_jobs(pg_temp.key(8),1,false,'mock')->'jobs'->0 as job;
select is(pg_temp.settle()->>'accepted','false','T20 reclaimed job rejects stale token');
update claims set job=(select job from reclaimed);
select is((select job->>'attempts' from claims),'2','T20 crash recovery increments attempt');
select is(pg_temp.settle()->>'accepted','true','T20 new owner completes');
select is(pg_temp.read_photo(4)->>'syncStatus','synced','Submission synced');
update public.sync_jobs set checked_at=now()-interval '25 hours' where inspection_id=pg_temp.key(40);
update claims set job=public.claim_sync_jobs(pg_temp.key(8),1,true,'mock')->'jobs'->0;
select is((select job->>'reconciling' from claims),'true','Daily verification claims old completed work');
select is(jsonb_array_length(pg_temp.packet()->'rows'),29,'T21 reconciliation reuses the same mapping');
select is(pg_temp.settle()->>'accepted','true','Successful reconciliation');
do $$ begin
  perform public.review_defect(pg_temp.key(4),pg_temp.key(104),jsonb_build_object(
    'defectId',(select id from public.defects where inspection_id=pg_temp.key(40)),
    'newState','under_review','note','Follow-up','idempotencyKey',pg_temp.key(70)));
  perform public.append_correction(pg_temp.key(4),pg_temp.key(104),jsonb_build_object(
    'inspectionId',pg_temp.key(40),'reason','Clarify','correction',jsonb_build_object('additionalRemarks','Clarification'),
    'idempotencyKey',pg_temp.key(71)));
end $$;
create temporary table events as select public.sync_packet((entry->>'id')::uuid,(entry->>'token')::uuid) as packet
  from jsonb_array_elements(public.claim_sync_jobs(pg_temp.key(9),2,false,'mock')->'jobs') entry;
select is((select count(*)::int from events),2,'Correction and review have separate committed jobs');
select is((select packet->'rows'->0->'values'->>6 from events where packet->'rows'->0->>'tab'='Defect Events'),
  'Follow-up','Review packet preserves note');
select is((select packet->'rows'->0->'values'->>3 from events where packet->'rows'->0->>'tab'='Corrections'),
  'Clarification','Correction packet preserves appended value');
select * from finish();
rollback;
