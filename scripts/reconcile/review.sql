-- Read-only operator review. Keep file IDs and output on the authorized machine.
begin read only;
select id,inspection_id,state,attempts,last_error,created_at,next_attempt_at,locked_until,checked_at
from public.sync_jobs where state='dead' or (state='processing' and locked_until<=now())
  or (state='retry' and next_attempt_at<=now())
order by created_at limit 100;

select p.id,p.inspection_id,p.drive_file_id,p.sha256,p.bytes,p.status,i.state,i.inspection_date
from public.inspection_photos p join public.inspections i on i.id=p.inspection_id
left join private.orphan_review o on o.photo_id=p.id
where (o.queued_at is not null and o.reviewed_at is null)
   or (p.status in ('reserved','failed') and coalesce(p.upload_until,p.created_at)<now())
order by p.created_at limit 100;
commit;
