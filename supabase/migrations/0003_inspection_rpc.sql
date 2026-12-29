begin;

-- Direct relationship for a single RLS-scoped detail query. The original
-- composite response foreign key still enforces the defect's item identity.
alter table public.defects add foreign key(inspection_id) references public.inspections(id);

-- A migration alone never authorizes use of the unapproved form.
create table private.local_demo (
  enabled boolean primary key check(enabled)
);
alter table private.local_demo enable row level security;
revoke all on private.local_demo from public,anon,authenticated,service_role;
create function private.demo_enabled() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from private.local_demo where enabled);
$$;
revoke all on function private.demo_enabled() from public,anon,authenticated;
grant execute on function private.demo_enabled() to authenticated;
alter policy template_read on public.checklist_templates using (
  private.role_of_me()='admin' or (private.role_of_me() is not null and published_at is not null
    and (not demo_only or private.demo_enabled()))
);

create function private.reject_change() returns trigger language plpgsql set search_path='' as $$
begin
  raise exception 'immutable record' using errcode='23514';
end $$;
create trigger lock_submitted before update or delete on public.inspections
  for each row when (old.state='submitted') execute function private.reject_change();
create trigger lock_published before update or delete on public.checklist_templates
  for each row when (old.published_at is not null) execute function private.reject_change();
create trigger lock_corrections before update or delete on public.inspection_corrections
  for each row execute function private.reject_change();
create trigger lock_events before update or delete on public.defect_events
  for each row execute function private.reject_change();

create function private.guard_child() returns trigger language plpgsql set search_path='' as $$
declare parent uuid;
begin
  if tg_table_name='checklist_items' then
    if tg_op='UPDATE' and old.template_id<>new.template_id then
      raise exception 'cannot reparent' using errcode='23514';
    end if;
    parent:=case when tg_op='DELETE' then old.template_id else new.template_id end;
    perform 1 from public.checklist_templates where id=parent and published_at is null for update;
  else
    if tg_op='UPDATE' and old.inspection_id<>new.inspection_id then
      raise exception 'cannot reparent' using errcode='23514';
    end if;
    parent:=case when tg_op='DELETE' then old.inspection_id else new.inspection_id end;
    perform 1 from public.inspections where id=parent and state='draft' for update;
  end if;
  if not found then raise exception 'locked parent' using errcode='23514'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger guard_items before insert or update or delete on public.checklist_items
  for each row execute function private.guard_child();
create trigger guard_responses before insert or update or delete on public.inspection_responses
  for each row execute function private.guard_child();
create trigger guard_photos before insert or update or delete on public.inspection_photos
  for each row execute function private.guard_child();

create function private.guard_publication() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_table_name='category_templates' then
    perform 1 from public.checklist_templates where id=new.template_id and category=new.category
      and published_at is not null and (not demo_only or private.demo_enabled()) for share;
    if not found then raise exception 'invalid template' using errcode='23514'; end if;
  elsif new.published_at is not null then
    if (select count(*) from public.checklist_items where template_id=new.id) not between 1 and 100
       or exists(select from public.checklist_items where template_id=new.id
         and (btrim(item_code)='' or btrim(section)='' or btrim(label_en)='')) then
      raise exception 'invalid items' using errcode='23514';
    end if;
  end if;
  return new;
end $$;
create trigger check_pointer before insert or update on public.category_templates
  for each row execute function private.guard_publication();
create trigger check_publish before insert or update on public.checklist_templates
  for each row execute function private.guard_publication();

-- All operations in this phase are behind explicit demo activation.
create function private.inspection_actor(p_actor uuid,p_session uuid,allowed public.app_role[])
returns public.app_role language plpgsql set search_path='' as $$
declare r public.app_role; n int;
begin
  r:=private.require_actor(p_actor,p_session);
  if not (r=any(allowed)) or not private.demo_enabled() then
    raise exception 'access denied' using errcode='42501';
  end if;
  insert into private.staff_limits as lim values (p_actor,now(),1)
    on conflict(actor_id) do update set
      started=case when lim.started<now()-interval '1 minute' then now() else lim.started end,
      calls=case when lim.started<now()-interval '1 minute' then 1 else lim.calls+1 end
    returning calls into n;
  if n>60 then raise exception 'rate limited' using errcode='P0429'; end if;
  return r;
end $$;

-- Both new and resumed drafts require current scope. A new template version
-- does not change the wording or validation rules belonging to a saved draft.
create function private.eligible(p_actor uuid,p_vehicle uuid,p_site uuid,p_template uuid)
returns public.vehicles language plpgsql set search_path='' as $$
declare v public.vehicles%rowtype; today date:=private.colombo_today();
begin
  select x.* into v from public.vehicles x join public.sites s on s.id=x.site_id
    join public.assignments a on a.vehicle_id=x.id
    where x.id=p_vehicle and (p_site is null or x.site_id=p_site) and x.category='road'
      and x.active and s.active and a.supervisor_id=p_actor and a.cancelled_at is null
      and today>=greatest(s.active_from,x.active_from,a.valid_from)
      and today<=least(coalesce(x.active_until,'infinity'),coalesce(s.active_until,'infinity'),
        coalesce(a.valid_until,'infinity'))
    for share of x,s,a;
  if not found then raise exception 'not assigned' using errcode='42501'; end if;
  if p_template is not null and not exists(select from public.checklist_templates
    where id=p_template and published_at is not null and category=v.category and demo_only) then
    raise exception 'invalid template' using errcode='P0422';
  end if;
  return v;
end $$;

create function private.owned_draft(p_actor uuid,p_id uuid)
returns public.inspections language plpgsql set search_path='' as $$
declare i public.inspections%rowtype;
begin
  select * into i from public.inspections where id=p_id and supervisor_id=p_actor for update;
  if not found then raise exception 'not available' using errcode='42501'; end if;
  if i.state='draft' then
    if i.inspection_date<>private.colombo_today() then
      raise exception 'expired' using errcode='P0410';
    end if;
    perform private.eligible(p_actor,i.vehicle_id,i.site_id,i.template_id);
  end if;
  return i;
end $$;

create function private.driver_name(p_site uuid,p_driver uuid) returns text
language plpgsql set search_path='' as $$
declare driver text;
begin
  select display_name into driver from public.drivers where id=p_driver and site_id=p_site and active
    and active_from<=private.colombo_today()
    and (active_until is null or active_until>=private.colombo_today()) for share;
  if not found then raise exception 'invalid driver' using errcode='P0422'; end if;
  return driver;
end $$;

create function public.create_draft(p_actor uuid,p_session uuid,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  target uuid:=(p_body->>'clientDraftId')::uuid; vehicle uuid:=(p_body->>'vehicleId')::uuid;
  v public.vehicles%rowtype; i public.inspections%rowtype; tid uuid;
begin
  perform private.inspection_actor(p_actor,p_session,'{supervisor}');
  perform pg_advisory_xact_lock(hashtextextended(target::text,0));
  if exists(select from public.inspections where id=target) then
    i:=private.owned_draft(p_actor,target);
    if i.vehicle_id<>vehicle then raise exception 'key conflict' using errcode='40001'; end if;
  else
    v:=private.eligible(p_actor,vehicle,null,null);
    if exists(select from public.inspections where vehicle_id=vehicle and slot='daily'
        and inspection_date=private.colombo_today() and state='submitted') then
      raise exception 'already inspected' using errcode='P0408';
    end if;
    select t.id into tid from public.category_templates c join public.checklist_templates t
      on t.id=c.template_id where c.category=v.category and t.published_at is not null
      and t.demo_only for share of c;
    if not found then raise exception 'no local checklist' using errcode='P0422'; end if;
    insert into public.inspections(id,vehicle_id,site_id,supervisor_id,template_id,inspection_date,
      vehicle_registration_snapshot,site_name_snapshot,supervisor_name_snapshot)
      values(target,v.id,v.site_id,p_actor,tid,private.colombo_today(),v.registration,
        (select name from public.sites where id=v.site_id),
        (select display_name from public.profiles where id=p_actor))
      returning * into i;
  end if;
  return jsonb_build_object('id',i.id,'templateId',i.template_id,'draftVersion',i.draft_version);
end $$;

create function public.save_draft(p_actor uuid,p_session uuid,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  i public.inspections%rowtype; h jsonb:=p_body->'header'; a jsonb:=p_body->'answers';
  driver uuid:=(h->>'driverId')::uuid; driver_label text; prev jsonb; reply jsonb;
  expected int:=(p_body->>'expectedVersion')::int; op text:='save:'||expected;
  keyed jsonb:=p_body||jsonb_build_object('idempotencyKey',p_body->>'id');
begin
  perform private.inspection_actor(p_actor,p_session,'{supervisor}');
  i:=private.owned_draft(p_actor,(p_body->>'id')::uuid);
  if i.state<>'draft' then raise exception 'already submitted' using errcode='P0408'; end if;
  prev:=private.replay(p_actor,op,keyed);
  if prev is not null and i.draft_version=expected+1 then return prev; end if;
  if i.draft_version is distinct from expected then raise exception 'stale' using errcode='40001'; end if;
  if driver is not null then driver_label:=private.driver_name(i.site_id,driver); end if;
  if jsonb_typeof(h) is distinct from 'object' or jsonb_typeof(a) is distinct from 'array'
    or jsonb_array_length(a)>100 or jsonb_typeof(h->'attested') is distinct from 'boolean'
    or exists(select from jsonb_array_elements(a) x
      left join public.checklist_items k on k.template_id=i.template_id and k.id=(x->>'itemId')::uuid
      where k.id is null or not k.allow_na and x->>'answer'='na')
    or jsonb_array_length(a)<>(select count(distinct (x->>'itemId')::uuid) from jsonb_array_elements(a) x)
    then raise exception 'invalid responses' using errcode='P0422'; end if;
  delete from public.inspection_responses where inspection_id=i.id;
  insert into public.inspection_responses(inspection_id,template_id,item_id,answer,remarks)
    select i.id,i.template_id,(x->>'itemId')::uuid,(x->>'answer')::public.answer_value,x->>'remarks'
    from jsonb_array_elements(a) x;
  update public.inspections set driver_id=driver,driver_name_snapshot=driver_label,
    mileage_km=(h->>'mileageKm')::int,additional_remarks=h->>'additionalRemarks',
    attested=(h->>'attested')::boolean,updated_at=clock_timestamp(),draft_version=draft_version+1
    where id=i.id returning * into i;
  reply:=jsonb_build_object('id',i.id,'draftVersion',i.draft_version,'updatedAt',i.updated_at);
  update private.request_keys set result=reply
    where actor_id=p_actor and operation=op and idempotency_key=i.id;
  return reply;
end $$;

create function public.finalize_inspection(p_actor uuid,p_session uuid,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.inspections%rowtype; driver text; sync text;
begin
  perform private.inspection_actor(p_actor,p_session,'{supervisor}');
  i:=private.owned_draft(p_actor,(p_body->>'draftId')::uuid);
  if i.state='draft' then
    if i.draft_version is distinct from (p_body->>'expectedVersion')::int then
      raise exception 'stale' using errcode='40001';
    end if;
    if not i.attested or i.driver_id is null then raise exception 'missing signoff' using errcode='P0422'; end if;
    driver:=private.driver_name(i.site_id,i.driver_id);
    if exists(select from public.checklist_items k
        left join public.inspection_responses r on r.inspection_id=i.id and r.item_id=k.id
        where k.template_id=i.template_id and ((k.required and r.item_id is null)
          or (not k.allow_na and r.answer='na'))) then
      raise exception 'invalid answers' using errcode='P0422';
    end if;
    if exists(select from public.inspection_photos p where p.inspection_id=i.id and p.status in ('reserved','failed'))
      or exists(select from public.checklist_items k join public.inspection_responses r on r.item_id=k.id
        where r.inspection_id=i.id and r.answer='defect' and k.photo_required_on_defect
          and not exists(select from public.inspection_photos p
            where p.inspection_id=i.id and p.item_id=k.id and p.status='ready')) then
      raise exception 'evidence incomplete' using errcode='P0423';
    end if;
    begin
      update public.inspections set state='submitted',submitted_at=clock_timestamp(),
        updated_at=clock_timestamp(),driver_name_snapshot=driver,
        reference='INS-'||to_char(i.inspection_date,'YYYYMMDD')||'-'||nextval('private.inspection_reference_seq')
        where id=i.id returning * into i;
    exception when unique_violation then
      raise exception 'already inspected' using errcode='P0408';
    end;
    insert into public.defects(inspection_id,item_id)
      select inspection_id,item_id from public.inspection_responses where inspection_id=i.id and answer='defect';
    insert into public.audit_logs(actor_id,action,entity_type,entity_id)
      values(p_actor,'inspection.submit','inspection',i.id);
    insert into public.sync_jobs(inspection_id,event_key) values(i.id,'inspection:'||i.id);
  end if;
  select state::text into sync from public.sync_jobs where event_key='inspection:'||i.id;
  return jsonb_build_object('id',i.id,'reference',i.reference,'submittedAt',i.submitted_at,'syncStatus',sync);
end $$;

-- Append-only post-submission actions. Keep the original answers and snapshots.
create function private.log_event(actor uuid,inspection uuid,entity uuid,op text,event_key_suffix text,
    body jsonb,reply jsonb) returns jsonb language plpgsql set search_path='' as $$
begin
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(actor,op,case when op='defect.review' then 'defect' else 'inspection' end,
      entity,jsonb_build_object('event',event_key_suffix));
  insert into public.sync_jobs(inspection_id,event_key) values(inspection,op||':'||event_key_suffix);
  update private.request_keys set result=reply
    where actor_id=actor and operation=op and idempotency_key=(body->>'idempotencyKey')::uuid;
  return reply;
end $$;

create function public.review_defect(p_actor uuid,p_session uuid,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  r public.app_role; d public.defects%rowtype; site uuid; prev jsonb; eid bigint;
  target public.defect_state:=(p_body->>'newState')::public.defect_state;
begin
  r:=private.inspection_actor(p_actor,p_session,'{junior,senior,admin}');
  select * into d from public.defects where id=(p_body->>'defectId')::uuid for update;
  select site_id into site from public.inspections where id=d.inspection_id and state='submitted';
  if not found then raise exception 'unavailable' using errcode='42501'; end if;
  if r='junior' then
    perform 1 from public.site_memberships where profile_id=p_actor and site_id=site for share;
    if not found then raise exception 'access denied' using errcode='42501'; end if;
  end if;
  prev:=private.replay(p_actor,'defect.review',p_body);
  if prev is not null then return prev; end if;
  if not ((d.state='open' and target='under_review') or (d.state='under_review' and target='resolved')
      or (d.state='resolved' and target='closed')) or nullif(btrim(p_body->>'note'),'') is null then
    raise exception 'invalid transition' using errcode='P0422';
  end if;
  insert into public.defect_events(defect_id,actor_id,new_state,note)
    values(d.id,p_actor,target,p_body->>'note') returning id into eid;
  update public.defects set state=target where id=d.id;
  return private.log_event(p_actor,d.inspection_id,d.id,'defect.review',eid::text,p_body,
    jsonb_build_object('state',target,'eventId',eid::text));
end $$;

create function public.append_correction(p_actor uuid,p_session uuid,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target uuid:=(p_body->>'inspectionId')::uuid; prev jsonb; cid uuid; c jsonb:=p_body->'correction';
begin
  -- A17 in the decision log keeps demo corrections restricted to senior staff.
  perform private.inspection_actor(p_actor,p_session,'{senior}');
  perform 1 from public.inspections where id=target and state='submitted' for share;
  if not found then raise exception 'unavailable' using errcode='42501'; end if;
  prev:=private.replay(p_actor,'inspection.correct',p_body);
  if prev is not null then return prev; end if;
  if jsonb_typeof(c) is distinct from 'object' or (c-'additionalRemarks')<>'{}'
    or jsonb_typeof(c->'additionalRemarks') is distinct from 'string'
    or length(btrim(c->>'additionalRemarks')) not between 1 and 4000
    or nullif(btrim(p_body->>'reason'),'') is null then
    raise exception 'invalid correction' using errcode='P0422';
  end if;
  insert into public.inspection_corrections(inspection_id,actor_id,reason,correction)
    values(target,p_actor,p_body->>'reason',c) returning id into cid;
  return private.log_event(p_actor,target,target,'inspection.correct',cid::text,p_body,
    jsonb_build_object('correctionId',cid));
end $$;

-- Migration-managed version one. Only authorized admins may publish a subsequent
-- demo road version. Serializing on the active pointer prevents lost updates.
create function public.publish_template(p_actor uuid,p_session uuid,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_version int; tid uuid; items jsonb:=p_body->'items';
begin
  perform private.inspection_actor(p_actor,p_session,'{admin}');
  select t.version into current_version from public.category_templates c
    join public.checklist_templates t on t.id=c.template_id
    where c.category='road' and t.code='demo-road' and t.demo_only for update of c;
  if not found or current_version is distinct from (p_body->>'basedOnVersion')::int then
    raise exception 'stale' using errcode='40001';
  end if;
  if p_body->>'category'<>'road' or p_body->>'code'<>'demo-road'
    or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 100
    or nullif(btrim(p_body->>'title'),'') is null then
    raise exception 'invalid template' using errcode='P0422';
  end if;
  insert into public.checklist_templates(code,version,category,title,demo_only)
    values('demo-road',current_version+1,'road',p_body->>'title',true) returning id into tid;
  insert into public.checklist_items(template_id,item_code,section,label_en,label_si,required,
    allow_na,photo_required_on_defect,sort_order)
    select tid,x->>'code',x->>'section',x->>'labelEn',x->>'labelSi',(x->>'required')::boolean,
      (x->>'allowNa')::boolean,(x->>'photoRequiredOnDefect')::boolean,n
    from jsonb_array_elements(items) with ordinality as list(x,n);
  update public.checklist_templates set published_at=clock_timestamp() where id=tid;
  update public.category_templates set template_id=tid where category='road';
  insert into public.audit_logs(actor_id,action,entity_type,entity_id)
    values(p_actor,'template.publish','template',tid);
  return jsonb_build_object('templateId',tid,'version',current_version+1);
end $$;

revoke all on function private.reject_change(),private.guard_child(),private.guard_publication(),
  private.inspection_actor(uuid,uuid,public.app_role[]),private.eligible(uuid,uuid,uuid,uuid),
  private.owned_draft(uuid,uuid),private.driver_name(uuid,uuid),
  private.log_event(uuid,uuid,uuid,text,text,jsonb,jsonb)
  from public,anon,authenticated;
revoke all on function public.create_draft(uuid,uuid,jsonb),public.save_draft(uuid,uuid,jsonb),
  public.finalize_inspection(uuid,uuid,jsonb),public.review_defect(uuid,uuid,jsonb),
  public.append_correction(uuid,uuid,jsonb),public.publish_template(uuid,uuid,jsonb)
  from public,anon,authenticated;
grant execute on function public.create_draft(uuid,uuid,jsonb),public.save_draft(uuid,uuid,jsonb),
  public.finalize_inspection(uuid,uuid,jsonb),public.review_defect(uuid,uuid,jsonb),
  public.append_correction(uuid,uuid,jsonb),public.publish_template(uuid,uuid,jsonb)
  to service_role;
commit;
