# Private evidence and register operations

Phase 4 is a synthetic review build. All company decisions and production gates remain open. No live
Google grant, scheduler or provider quota has been verified.

## Local review

Follow the [local setup](../README.md). For the standalone demo choose **Use sample image**. The
generated illustration, temporary object URLs and mock register live in memory. Reload clears them.
Never use employee photos, real registration numbers or signed forms in testing.

For the disposable Supabase path, apply migrations 0001 through 0005 and run the rollback tests
before activating the demo. Only `npm run db:demo` enables both the provisional template and mock
provider. `npm run functions:local` creates an ignored environment file with a random local worker
credential. Do not copy the file into other environments. `npm run sync:watch` calls only the
loopback worker, checking pending jobs every 30 seconds and old completed jobs every ten minutes.
For one batch use `npm run sync:local` or `npm run reconcile:local`. The mock adapters persist bytes
in `private.mock_files` and register values in `private.mock_cells`. These tables must stay empty
outside local mock testing.

1. Start a supervisor draft and attach a synthetic JPEG to an item. Verify that another supervisor
   and an executive cannot open the draft. Try a bad image, a missing item and an oversized file.
2. Interrupt a test upload. Save answers separately. **Retry upload** reuses the same bytes and ID
   while the tab retains them. A lease may last 90 seconds. On reopening a draft use **Verify** to
   check the previously bound Drive ID without uploading another file. If the bytes never arrived,
   remove the incomplete reservation and reattach. Unfinished uploads block submission.
3. Stop the mock worker. Submit a completed inspection and record the reference. Retry with the same
   draft, confirm the reference is unchanged and check that evidence is locked. The executive at the
   captured site should now see the same record. Restart the worker, refresh status and verify one
   summary, one row per answer and one row per ready photo. Test a defect event and correction.
4. In a disposable database test receipt loss, lease expiry and accidental key edits. Use the SQL
   and HTTP tests described in the README. An independent operator should confirm the mock tests on
   an approved Google sandbox before launch.

## Owner-authorized Google sandbox only

**Stop here until the owner authorizes external changes.** Use an isolated test project and
synthetic data, a separate database and an approved company-controlled test account. Do not run the
provisional initializer against production. Do not reuse a mock database with Google. No billing
change is part of setup.

1. Confirm the custodian, recovery and two-factor access, test quota, retention and authorized
   users. Enable only the approved Drive and Sheets APIs in the designated Google project. Configure
   the OAuth audience and consent settings for the account. Create a desktop OAuth client. Use
   [the loopback flow with PKCE](https://developers.google.com/identity/protocols/oauth2/native-app)
   and only the
   [per-file Drive scope](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).
   The owner completes consent locally. Keep the same OAuth application for reconnects.
2. On the approved workstation use a protected shell with no tracing, recording or shared history.
   Provide `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OWNER_EMAIL` and `GOOGLE_SECRET_DIR`
   through the approved credential manager. The last value must be an absolute path to an empty,
   owner-only directory with mode 0700 on encrypted storage outside the repository. Do not put
   credentials on a command line. From the checkout run
   `npm run bootstrap:google -- --owner-consent YYYY` with the intended year. Open the single-use
   consent link privately. Never forward or record it.
3. The tool checks the account, searches for tagged app resources and provisions missing resources.
   It verifies private ownership of the root, Evidence, Registers, Backups, Documentation and the
   annual workbook. Headers cover Inspections, Checklist Responses, Evidence, Defect Events and
   Corrections. Only one operator should run setup at a time. If setup stops, review partially
   created resources and duplicates before retrying. Do not replace a workbook on a failed lookup.
4. The tool writes `fleet-YYYY.env` and `register-YYYY.sql` with mode 0600. Treat both as private.
   Review the database target and mapping. In the isolated test database only, enable the demo
   initializer with `select private.install_road_demo()` and apply the reviewed mapping as database
   owner. The mapping pins the provider, evidence folder and year. Import the environment file
   directly into the authorized server secret store. Discard temporary copies under company policy.
   Keep all Google settings, the worker secret and service credentials outside Vite and Git. Set
   explicit browser origins in `ALLOWED_ORIGINS`. The normal website build remains locked.
5. Check a controlled upload and readback, access denial from another site, a lost upload response,
   all five tabs, automatic delivery and replays under a revoked grant. The upload uses a
   [pre-generated file ID](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/generateIds),
   [multipart creation](https://developers.google.com/workspace/drive/api/guides/manage-uploads), a
   byte count and a fresh SHA-256 check. Never grant public access. The current adapter rejects
   shared resources, including individually shared workbooks. Grant access through the app.
6. Before each new year have the owner register the next workbook. Test a sustained refresh beyond
   the external testing period. Review
   [Google refresh-token conditions](https://developers.google.com/identity/protocols/oauth2#expiration)
   and complete publishing or verification as applicable before any production rollout.

## Scheduling and recovery

- After explicit owner approval verify the selected project's Cron, pg_net, Vault, function timeout,
  free quotas and regional configuration. Generate a strong random worker secret of at least 32
  bytes. Set `SYNC_WORKER_SECRET` server-side and import the same value as `fleet_worker_secret` in
  Vault. Set `fleet_worker_url` to the exact HTTPS sync-worker endpoint without query parameters.
  Restrict access to Vault, network request tables and scheduler logs. The worker is the only
  function with gateway JWT verification disabled. It checks `x-worker-secret` independently,
  refuses browser origins and accepts no job identifiers.
- Review the
  [Supabase scheduling guide](https://supabase.com/docs/guides/functions/schedule-functions) and
  [schedule template](../scripts/reconcile/schedule.sql) before applying it. The template requests a
  batch every five minutes and a reconciliation batch every ten minutes. Verify actual delivery and
  last success using a synthetic record. Rotate both secret copies together.
- Each invocation claims up to three jobs under three-minute leases. The worker reads the mapped
  keys, writes only changed ranges using
  [RAW batch updates](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchUpdate)
  and settles using the lease token. A transient error schedules a delayed retry with jitter and
  Retry-After support. Eight attempts or a permanent failure needs review. The rolling check takes
  three jobs older than 24 hours at a time. Measure coverage and backlog before increasing cadence.
- Daily, after queued writes drain, an authorized operator should check each active year using
  `npm run reconcile:google -- --owner-review YYYY` on the protected workstation. Supply the server
  environment from the secret manager and `PGSERVICE` for an approved psql connection with verified
  TLS, access to private mappings and permission to append audit entries. The comparison reads
  column A in blocks of up to 2,000 rows, reports counts, and audits mismatches. Exit 0 indicates a
  match, 1 an incomplete review, 2 a mismatch. Investigate concurrent changes and pending jobs. No
  Sheet cells are modified by this command.
- Never sort, insert or delete rows on machine-managed tabs. Use separate analysis copies. Empty
  mapped rows can be repaired from PostgreSQL. A different key, changed header or surprising count
  needs investigation. Pause the scheduler, preserve a copy, review the mapping and obtain approval
  before restoration or a rebuild. A concurrent manual edit can still race a write.
- Run [review.sql](../scripts/reconcile/review.sql) privately to inspect failures and abandoned or
  removed uploads. Compare the bound file ID, inspection and photo app properties, size and hash.
  Keep unresolved files pending review. No automatic deletion is authorized. For `RECONNECT` repeat
  owner consent with the same client, verify access to existing files and check the stored mapping.
  For `SETUP_REQUIRED` verify the registered year. After resolving the cause, use
  [requeue.sql](../scripts/reconcile/requeue.sql) with psql variable `job_id` for one reviewed dead
  job. Check the audit entry, fixed destination and final status. A missing workbook requires an
  approved recovery plan. Keep the original database record intact.
