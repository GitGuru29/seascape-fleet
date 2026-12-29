begin;
alter table public.inspection_photos add column upload_lease uuid, add column upload_until timestamptz;
alter table public.sync_jobs add column worker_id uuid, add column checked_at timestamptz,
  add column workbook_period text, add column reconciling boolean not null default false;
create index sync_expiry on public.sync_jobs(locked_until) where state='processing';
create index sync_verified on public.sync_jobs(checked_at) where state='done';
create index sync_inspection on public.sync_jobs(inspection_id,state);
create table private.integration_mode(mode text primary key check(mode in ('mock','google')));
create unique index one_integration on private.integration_mode((true));
create table private.drive_folders(parent_id text,folder_name text,file_id text not null unique,primary key(parent_id,folder_name));
create table private.orphan_review(photo_id uuid primary key references public.inspection_photos,
  queued_at timestamptz not null default now(),reviewed_at timestamptz);
-- Explicit local adapter state. Never copy these fixtures to a company project.
create table private.mock_files(file_id text primary key,content bytea not null check(octet_length(content) between 1 and 2097152));
create table private.mock_cells(book text,tab text,n integer,cells jsonb not null,primary key(book,tab,n));
alter table private.integration_mode enable row level security;
alter table private.drive_folders enable row level security;
alter table private.orphan_review enable row level security;
alter table private.mock_files enable row level security;
alter table private.mock_cells enable row level security;
revoke all on private.integration_mode,private.drive_folders,private.orphan_review,private.mock_files,private.mock_cells
  from public,anon,authenticated,service_role;

create function private.check_integration(requested text) returns void language plpgsql set search_path='' as $$
begin
  if not private.demo_enabled() or not exists(select from private.integration_mode where mode=requested) then
    raise exception 'integration disabled' using errcode='42501';
  end if;
end $$;

create function public.photo_mutate(p_actor uuid,p_session uuid,p_action text,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.inspections%rowtype; p public.inspection_photos%rowtype;
  target uuid:=(p_body->>'photoId')::uuid; item uuid:=(p_body->>'itemId')::uuid;
  f text:=p_body->>'fileId'; token uuid:=(p_body->>'lease')::uuid;
  digest text:=p_body->>'sha256'; size int:=(p_body->>'bytes')::int; mime text:=p_body->>'mime';
begin
  perform private.inspection_actor(p_actor,p_session,'{supervisor}');
  perform private.check_integration(p_body->>'mode');
  i:=private.owned_draft(p_actor,(p_body->>'draftId')::uuid);
  if i.state<>'draft' then raise exception 'locked' using errcode='40001'; end if;
  select * into p from public.inspection_photos where id=target for update;
  if p.id is not null and p.inspection_id<>i.id then raise exception 'unavailable' using errcode='42501'; end if;
  -- Check current scope and the per-actor rate limit before CPU-intensive decoding.
  if p_action='preflight' then
    if item is not null and not exists(select from public.checklist_items where id=item and template_id=i.template_id) then
      raise exception 'bad item' using errcode='P0422';
    end if;
    return '{}';
  end if;
  if p_action='remove' then
    if p.id is null or p.status='removed' then return jsonb_build_object('removed',true); end if;
    if p.upload_until>now() then raise exception 'busy' using errcode='40001'; end if;
    update public.inspection_photos set status='removed',upload_lease=null,upload_until=null where id=target;
    if p.drive_file_id is not null then insert into private.orphan_review values(target,now(),null); end if;
    insert into public.audit_logs(actor_id,action,entity_type,entity_id) values(p_actor,'photo.remove','photo',target);
    return jsonb_build_object('removed',true);
  end if;
  -- A resumed draft can verify a previously bound upload without resending local bytes.
  if p_action='recover' then
    if p.id is null or p.status not in ('failed','reserved') or p.drive_file_id is null then
      raise exception 'no pending upload' using errcode='P0422';
    end if;
    if p.upload_until>now() then raise exception 'busy' using errcode='40001'; end if;
    update public.inspection_photos set status='reserved',upload_lease=gen_random_uuid(),
      upload_until=clock_timestamp()+interval '90 seconds' where id=target returning * into p;
    return jsonb_build_object('lease',p.upload_lease,'fileId',p.drive_file_id,'itemId',p.item_id,
      'mime',p.mime_type,'bytes',p.bytes,'sha256',p.sha256,'vehicleId',i.vehicle_id,'date',i.inspection_date);
  end if;
  if digest is null or size is null or mime is null or
    (item is not null and not exists(select from public.checklist_items where id=item and template_id=i.template_id)) then
    raise exception 'bad metadata' using errcode='P0422';
  end if;
  if p.id is not null and (p.status='removed' or p.sha256 is distinct from digest or
    p.item_id is distinct from item or p.bytes is distinct from size or p.mime_type is distinct from mime) then
    raise exception 'key reused' using errcode='40001';
  end if;
  if p_action='reserve' then
    if p.status='ready' then return jsonb_build_object('status','ready'); end if;
    if p.upload_until>now() then raise exception 'busy' using errcode='40001'; end if;
    if p.id is null then
      if (select count(*) from public.inspection_photos where inspection_id=i.id and status<>'removed')>=5 then
        raise exception 'photo limit' using errcode='P0422';
      end if;
      insert into public.inspection_photos(id,inspection_id,template_id,item_id,sha256,mime_type,bytes)
        values(target,i.id,i.template_id,item,digest,mime,size);
    end if;
    update public.inspection_photos set status='reserved',upload_lease=gen_random_uuid(),
      upload_until=clock_timestamp()+interval '90 seconds' where id=target returning * into p;
    return jsonb_build_object('lease',p.upload_lease,'fileId',p.drive_file_id,'status',p.status);
  end if;
  if p.id is null or token is null or p.upload_lease is distinct from token or p.upload_until<=now()
      or p.status<>'reserved' then raise exception 'lease conflict' using errcode='40001'; end if;
  if p_action='bind' and f ~ '^[A-Za-z0-9_-]{5,200}$' and (f like 'mock-%')=((p_body->>'mode')='mock') then
    update public.inspection_photos set drive_file_id=coalesce(drive_file_id,f) where id=target returning * into p;
    return jsonb_build_object('fileId',p.drive_file_id,'vehicleId',i.vehicle_id,'date',i.inspection_date);
  elsif p_action='complete' and f=p.drive_file_id then
    update public.inspection_photos set status='ready',upload_lease=null,upload_until=null where id=target;
    insert into public.audit_logs(actor_id,action,entity_type,entity_id) values(p_actor,'photo.ready','photo',target);
  elsif p_action='fail' then
    update public.inspection_photos set status='failed',upload_lease=null,upload_until=null where id=target;
  else raise exception 'invalid operation' using errcode='P0422'; end if;
  return jsonb_build_object('photoId',target);
end $$;

-- Internal IDs are returned only for a single authorized server download.
create function public.evidence_read(p_actor uuid,p_session uuid,p_inspection uuid,p_photo uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.app_role; i public.inspections%rowtype; result jsonb; sync text;
begin
  r:=private.require_actor(p_actor,p_session);
  select * into i from public.inspections where id=p_inspection;
  if not found or (r='supervisor' and i.supervisor_id<>p_actor)
      or (r<>'supervisor' and i.state<>'submitted') or
      (r='junior' and not exists(select from public.site_memberships where profile_id=p_actor and site_id=i.site_id))
    then raise exception 'unavailable' using errcode='42501'; end if;
  if i.state='draft' then perform private.eligible(p_actor,i.vehicle_id,i.site_id,i.template_id); end if;
  if p_photo is not null then
    select jsonb_build_object('fileId',drive_file_id,'mime',mime_type,'bytes',bytes,'sha256',sha256) into result
      from public.inspection_photos where inspection_id=i.id and id=p_photo and status='ready';
    if not found then raise exception 'unavailable' using errcode='42501'; end if;
    return result;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('photoId',id,'itemId',item_id,'status',status,
    'mime',mime_type,'bytes',bytes,'sha256',sha256) order by created_at,id),'[]') into result
    from public.inspection_photos where inspection_id=i.id and status<>'removed';
  select case when bool_or(state='dead') then 'attention' when bool_or(state<>'done') then 'pending'
    when count(*)>0 then 'synced' else 'none' end into sync from public.sync_jobs where inspection_id=i.id;
  return jsonb_build_object('photos',result,'syncStatus',sync);
end $$;

create function public.drive_folder(p_parent text,p_name text,p_proposed text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f text;
begin
  perform private.check_integration('google');
  if p_proposed is not null then
    insert into private.drive_folders values(p_parent,p_name,p_proposed) on conflict(parent_id,folder_name) do nothing;
  end if;
  select file_id into f from private.drive_folders where parent_id=p_parent and folder_name=p_name;
  return jsonb_build_object('id',f);
end $$;

create function public.mock_file(p_id text,p_payload text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform private.check_integration('mock');
  if p_id not like 'mock-%' then raise exception 'wrong mode' using errcode='42501'; end if;
  if p_payload is not null then
    insert into private.mock_files values(p_id,decode(p_payload,'base64')) on conflict do nothing;
    return '{}';
  end if;
  return jsonb_build_object('data',(select encode(content,'base64') from private.mock_files where file_id=p_id));
end $$;

create function public.mock_sheet(p_book text,p_rows jsonb,p_write boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; prior jsonb; cells jsonb:='[]';
begin
  perform private.check_integration('mock');
  if p_book not like 'mock-%' or jsonb_array_length(p_rows)>106 then raise exception 'invalid' using errcode='42501'; end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    select c.cells into prior from private.mock_cells c where c.book=p_book and c.tab=r->>'tab' and c.n=(r->>'row')::int;
    if p_write then
      insert into private.mock_cells values(p_book,r->>'tab',(r->>'row')::int,r->'values')
        on conflict(book,tab,n) do update set cells=excluded.cells;
    else cells:=cells||jsonb_build_array(coalesce(prior,'[]'::jsonb)); end if;
  end loop;
  return jsonb_build_object('values',cells);
end $$;

-- Only service code can request jobs. Retries preserve the initially selected period.
create function public.claim_sync_jobs(p_worker uuid,p_limit int,p_reconcile boolean,p_mode text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare jobs jsonb;
begin
  perform private.check_integration(p_mode);
  if p_worker is null or p_limit is null or p_limit not between 1 and 5 then raise exception 'invalid batch'; end if;
  with exhausted as (
    select id from public.sync_jobs where state='processing' and attempts>=8 and locked_until<=now()
      order by locked_until limit 10 for update skip locked
  ), expired as (
    update public.sync_jobs j set state='dead',last_error='LEASE_EXHAUSTED',lease_token=null,locked_until=null
      from exhausted where j.id=exhausted.id returning j.id
  )
  insert into public.audit_logs(action,entity_type,entity_id,metadata)
    select 'mirror.attention','sync_job',id,'{"code":"LEASE_EXHAUSTED"}'::jsonb from expired;
  with due as (
    select j.id,i.inspection_date from public.sync_jobs j join public.inspections i on i.id=j.inspection_id
      where i.state='submitted' and case when p_reconcile then
        j.state='done' and coalesce(j.checked_at,j.completed_at)<now()-interval '1 day'
      else j.attempts<8 and ((j.state in ('pending','retry') and j.next_attempt_at<=now())
        or (j.state='processing' and j.locked_until<=now())) end
      order by j.checked_at nulls first,j.next_attempt_at,j.id limit p_limit for update of j skip locked
  ), claimed as (
    update public.sync_jobs j set state='processing',worker_id=p_worker,lease_token=gen_random_uuid(),
      locked_until=clock_timestamp()+interval '3 minutes',attempts=case when p_reconcile then 1 else attempts+1 end,
      reconciling=p_reconcile or j.reconciling,
      workbook_period=coalesce(j.workbook_period,to_char(due.inspection_date,'YYYY'))
      from due where j.id=due.id returning j.id,j.lease_token,j.attempts,j.reconciling
  ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'token',lease_token,'attempts',attempts,'reconciling',reconciling)),'[]') into jobs from claimed;
  return jsonb_build_object('jobs',jobs);
end $$;

create function public.settle_sync_job(p_job uuid,p_token uuid,p_state public.job_state,p_delay int,p_error text,p_repaired boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.sync_jobs%rowtype;
begin
  if p_state not in ('done','dead','retry') or p_error !~ '^[A-Z_]{1,48}$' then raise exception 'invalid result'; end if;
  update public.sync_jobs set state=case when attempts>=8 and p_state='retry' then 'dead' else p_state end,
    last_error=p_error,completed_at=case when p_state='done' then now() else completed_at end,
    checked_at=case when p_state='done' then now() else checked_at end,
    next_attempt_at=now()+make_interval(secs=>greatest(0,p_delay)),locked_until=null,lease_token=null
    where id=p_job and state='processing' and lease_token=p_token and locked_until>now() returning * into j;
  if not found then return jsonb_build_object('accepted',false); end if;
  if p_repaired or j.state='dead' then
    insert into public.audit_logs(action,entity_type,entity_id,metadata)
      values(case when p_repaired then 'mirror.repair' else 'mirror.attention' end,
        'sync_job',p_job,jsonb_build_object('code',p_error));
  end if;
  if j.state='done' then update public.sync_jobs set reconciling=false where id=p_job; end if;
  return jsonb_build_object('accepted',true);
end $$;

create function public.allocate_sheet_row(p_period text,p_tab text,p_key text)
returns integer language plpgsql security definer set search_path='' as $$
declare dest integer;
begin
  if p_period !~ '^[0-9]{4}$' or p_tab not in ('Inspections','Checklist Responses','Evidence','Defect Events','Corrections')
    or length(p_key) not between 1 and 200 then raise exception 'invalid destination'; end if;
  insert into private.sheet_counters(workbook_period,tab) values(p_period,p_tab) on conflict do nothing;
  perform 1 from private.sheet_counters where workbook_period=p_period and tab=p_tab for update;
  select row_no into dest from private.sheet_rows where workbook_period=p_period and tab=p_tab and entity_key=p_key;
  if not found then
    update private.sheet_counters set next_row=next_row+1 where workbook_period=p_period and tab=p_tab returning next_row-1 into dest;
    insert into private.sheet_rows values(p_period,p_tab,p_key,dest);
  end if;
  return dest;
end $$;

create function private.mapped(period text,tab_name text,vals jsonb)
returns jsonb language sql volatile set search_path='' as $$
  select jsonb_build_array(jsonb_build_object('tab',tab_name,'row',
    public.allocate_sheet_row(period,tab_name,vals->>0),'values',vals));
$$;
create function public.sync_packet(p_job uuid,p_token uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.sync_jobs%rowtype; i public.inspections%rowtype; t public.checklist_templates%rowtype;
  dest text; book text; lines jsonb:='[]'; a record; n int;
begin
  select * into j from public.sync_jobs where id=p_job and state='processing' and
    lease_token=p_token and locked_until>now() for update;
  if not found then raise exception 'lease expired' using errcode='40001'; end if;
  dest:=j.workbook_period;
  if exists(select from private.integration_mode where mode='mock') then book:='mock-'||dest;
  else select spreadsheet_id into book from private.workbooks where workbook_period=dest; end if;
  if book is null then return '{"book":null}'; end if;
  select * into strict i from public.inspections where id=j.inspection_id and state='submitted';
  if j.event_key='inspection:'||i.id then
    select * into strict t from public.checklist_templates where id=i.template_id;
    select count(*) into n from public.defects where inspection_id=i.id;
    lines:=private.mapped(dest,'Inspections',jsonb_build_array(i.id,i.reference,i.inspection_date,
      i.submitted_at,i.vehicle_id,i.vehicle_registration_snapshot,i.site_name_snapshot,i.supervisor_id,
      i.supervisor_name_snapshot,coalesce(i.driver_name_snapshot,''),coalesce(i.mileage_km::text,''),t.code,
      t.version,case when n>0 then 'Defects recorded' else 'No defects recorded' end,n,coalesce(i.additional_remarks,''),i.attested));
    for a in select x.*,k.item_code,k.section,k.label_en from public.inspection_responses x
      join public.checklist_items k on k.id=x.item_id where x.inspection_id=i.id order by k.sort_order loop
      lines:=lines||private.mapped(dest,'Checklist Responses',jsonb_build_array(i.id||':'||a.item_code,
        i.id,i.reference,a.item_code,a.section,a.label_en,a.answer,coalesce(a.remarks,'')));
    end loop;
    for a in select x.*,k.item_code from public.inspection_photos x left join public.checklist_items k on k.id=x.item_id
      where x.inspection_id=i.id and x.status='ready' order by x.id loop
      lines:=lines||private.mapped(dest,'Evidence',jsonb_build_array(a.id,i.id,i.reference,coalesce(a.item_code,''),a.mime_type,a.bytes,a.sha256));
    end loop;
  elsif j.event_key like 'defect.review:%' then
    select e.*,k.item_code into strict a from public.defect_events e join public.defects d on e.defect_id=d.id
      join public.checklist_items k on k.id=d.item_id
      where e.id=split_part(j.event_key,':',2)::bigint and d.inspection_id=i.id;
    lines:=private.mapped(dest,'Defect Events',jsonb_build_array(j.event_key,a.defect_id,i.id,a.item_code,
      a.new_state,a.actor_id,a.note,a.created_at));
  elsif j.event_key like 'inspection.correct:%' then
    select * into strict a from public.inspection_corrections
      where id=split_part(j.event_key,':',2)::uuid and inspection_id=i.id;
    lines:=private.mapped(dest,'Corrections',jsonb_build_array(a.id,i.id,a.reason,
      a.correction->>'additionalRemarks',a.actor_id,a.created_at));
  else raise exception 'unknown event'; end if;
  return jsonb_build_object('book',book,'rows',lines);
end $$;

revoke all on function private.check_integration(text),private.mapped(text,text,jsonb) from public,anon,authenticated;
revoke all on function public.photo_mutate(uuid,uuid,text,jsonb),public.evidence_read(uuid,uuid,uuid,uuid),
  public.drive_folder(text,text,text),public.mock_file(text,text),public.mock_sheet(text,jsonb,boolean),
  public.claim_sync_jobs(uuid,int,boolean,text),public.settle_sync_job(uuid,uuid,public.job_state,int,text,boolean),
  public.allocate_sheet_row(text,text,text),public.sync_packet(uuid,uuid) from public,anon,authenticated;
grant execute on function public.photo_mutate(uuid,uuid,text,jsonb),public.evidence_read(uuid,uuid,uuid,uuid),
  public.drive_folder(text,text,text),public.mock_file(text,text),public.mock_sheet(text,jsonb,boolean),
  public.claim_sync_jobs(uuid,int,boolean,text),public.settle_sync_job(uuid,uuid,public.job_state,int,text,boolean),
  public.allocate_sheet_row(text,text,text),public.sync_packet(uuid,uuid) to service_role;
commit;
