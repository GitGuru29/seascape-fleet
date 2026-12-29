begin;
-- No automatic activation. Only a local operator or isolated rollback test calls this.
create function private.install_road_demo() returns void language plpgsql set search_path='' as $$
declare tid uuid;
begin
  insert into private.local_demo values(true) on conflict do nothing;
  if not found then return; end if;
  insert into public.checklist_templates(code,version,category,title,demo_only)
    values('demo-road',1,'road','Daily vehicle checklist',true) returning id into tid;
  insert into public.checklist_items(template_id,item_code,section,label_en,label_si,sort_order) values
    (tid,'gen.exterior','General','Exterior',null,1),
    (tid,'gen.interior','General','Interior',null,2),
    (tid,'gen.doors_mirrors','General','Doors & Mirrors',null,3),
    (tid,'gen.wipers','General','Wipers',null,4),
    (tid,'tyre.pressure','Tyres','Air Pressure',null,5),
    (tid,'tyre.condition','Tyres','Condition',null,6),
    (tid,'tyre.spare','Tyres','Spare Tyre',null,7),
    (tid,'eng.oil','Engine','Engine Oil',null,8),
    (tid,'eng.coolant','Engine','Coolant',null,9),
    (tid,'eng.battery','Engine','Battery',null,10),
    (tid,'eng.leakage','Engine','Leakage',null,11),
    (tid,'light.head','Lights','Head Lights',null,12),
    (tid,'light.brake_ind','Lights','Brake & Indicators',null,13),
    (tid,'light.reverse','Lights','Reverse Light',null,14),
    (tid,'light.horn','Lights','Horn',null,15),
    (tid,'safe.brake_steering','Safety','Brake & Steering',null,16),
    (tid,'safe.seatbelt','Safety','Seat Belt',null,17),
    (tid,'safe.extinguisher','Safety','Fire Extinguisher',null,18),
    (tid,'safe.toolkit','Safety','Tool Kit',null,19),
    (tid,'safe.dashcam','Safety','Dash Camera',null,20),
    (tid,'safe.dashcam_chip','Safety','Dash Camera Chip',null,21),
    (tid,'safe.cleaning','Safety','Cleaning Items',null,22),
    (tid,'safe.jack','Safety','Jack',null,23),
    (tid,'safe.grease_jack','Safety','Grease Jack',null,24),
    (tid,'doc.insurance','Documents','Insurance',null,25),
    (tid,'doc.revenue','Documents','Revenue License',null,26),
    (tid,'doc.emission','Documents','Emission Test',null,27);
  update public.checklist_templates set published_at=clock_timestamp() where id=tid;
  insert into public.category_templates(category,template_id) values('road',tid);
  insert into public.audit_logs(action,entity_type,entity_id)
    values('template.demo.install','template',tid);
end $$;
revoke all on function private.install_road_demo() from public,anon,authenticated,service_role;
commit;
