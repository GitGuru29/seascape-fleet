-- Operator only. Review extensions, quotas and both Vault entries before scheduling.
-- The stored URL is the exact HTTPS sync-worker endpoint. No credentials in job text.
begin;
select cron.schedule('seascape-register', '*/5 * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='fleet_worker_url'),
    headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',
      (select decrypted_secret from vault.decrypted_secrets where name='fleet_worker_secret')),
    body := '{}'::jsonb,timeout_milliseconds := 120000);
$job$);
select cron.schedule('seascape-reconcile', '3-59/10 * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='fleet_worker_url')||'?mode=reconcile',
    headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',
      (select decrypted_secret from vault.decrypted_secrets where name='fleet_worker_secret')),
    body := '{}'::jsonb,timeout_milliseconds := 120000);
$job$);
commit;
