-- Run from an authorized psql session with -v job_id=<reviewed UUID>.
-- After resolving the reported cause, retry exactly one dead job. Preserve all row mappings.
\set ON_ERROR_STOP on
begin;
with reset as (
  update public.sync_jobs set state='pending',attempts=0,locked_until=null,lease_token=null,
    worker_id=null,next_attempt_at=now() where id=:'job_id'::uuid and state='dead'
    returning id,last_error
)
insert into public.audit_logs(action,entity_type,entity_id,metadata)
  select 'mirror.requeue','sync_job',id,jsonb_build_object('previous',last_error,'operator',session_user)
  from reset returning entity_id;
commit;
