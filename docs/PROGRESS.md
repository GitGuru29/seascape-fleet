# Implementation progress

## Phase 0 · Discovery · 29 December 2026

**Local discovery work is ready for review. Company approval is pending.** The owner confirmed an
empty starting repository, a demo-only road form and no approved company rules yet. The project is
limited to one phase at a time.

### Completed

- Inspected the Desktop plan and local workspace. There was no checkout, parent agent file or
  existing application. Initialized local Git on main with the supplied GitHub URL as origin. The
  sandbox blocked GitHub DNS resolution and refused elevated network access. Remote state and
  visibility remain unverified.
- Preserved C01–C11 and the scope in the plan, omitted the company account address from the
  repository copy and kept the original file untouched.
- Recorded all 18 proposals, open questions and approval status in the [decision log](DECISIONS.md).
  The owner review worksheet is separate from source control so completed responses remain private.
- Captured the [road v1 review data](demo-road-v1.json) in source order, with blank answers and
  unverified Sinhala labels left null. No publication or actual inspection has occurred.
- No SQL, API, auth, cloud, billing or deployment changes. No application requirements have been
  marked implemented. The sample SQL is documentation.

### Checks and results

The commands in the [README](../README.md) use Deno 2.9.8. An offline attempt to run Prettier failed
with ENOTCACHED. The locally installed Deno formatter covered the authored Markdown, JSON and
TypeScript files.

| Check                                                                         | Outcome                                                                                                                              |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Deno format check, lint and type check                                        | Passed for the discovery files                                                                                                       |
| Deno discovery tests                                                          | 3 passed. Verified A01–A18 coverage, demo boundaries and all 27 source rows                                                          |
| Git whitespace and privacy checks                                             | Checked staged whitespace, sensitive file exclusions and common credential patterns                                                  |
| Owner worksheet                                                               | Four A4 pages. Verified all 45 fields blank, saved and reopened synthetic answers in a separate copy and reviewed each rendered page |
| Application build, database reset, migrations, RLS, browser and Google checks | Not run. These components do not exist yet                                                                                           |
| T01–T35                                                                       | All pending. Discovery checks do not count toward production acceptance                                                              |

### Outstanding decisions

- Confirm schedule and scope including holidays, shift changes, late entries, sign-off and account
  ownership. Verify the road form and translations against an approved blank original. Obtain a
  legible separate equipment form.
- Resolve the correction permission difference in A17. Confirm evidence, retention, user enrollment
  and recovery, ownership of private resources, backup responsibilities and written acceptance of
  free-plan risk.
- Keep production blocked under sections 2, 17 and 20. No cloud changes or release are authorized.
  Before any future push, verify the remote contents, instructions, privacy and ownership.

### Next checkpoint

Phase 1 is the local React, TypeScript and Vite foundation with navigation, local Supabase
configuration, initial migrations and synthetic test fixtures. Check prerequisites, test a clean
local reset and run the build and quality checks. Keep demo data isolated from production. No Phase
1 work has started.

## Phase 1 · Foundation · 29 December 2026

**The frontend checkpoint builds. Browser and live database gates remain open.** Git's tracking
reflog records the Phase 0 push of `3e10402` to `origin/main`. A new `git ls-remote` request failed
DNS resolution. Remote state was not independently refreshed.

### Implemented

- React, React Router, strict TypeScript, Vite, Tailwind, locally bundled Inter and a pinned npm
  lockfile. The standard build is a locked page.
- Supervisor, executive and admin demo layouts, keyboard-accessible controls, navigation, search,
  status filters, vehicle dialogs and read-only checklist grouping. The separate preview uses
  synthetic examples. No data changes, operational user sessions, Google access or cloud
  configuration.
- Supabase local configuration, minimal public environment example, static Pages headers and SPA
  fallback, reproducible local verification scripts.
- SQL migration `0001_core.sql` contains 17 public and four private tables, constraints, indexes,
  client revocations and RLS in one transaction. The pgTAP suite defines 12 assertions and
  rollback-only fixtures. No applied migration, new API, client database access, published template
  or live record.

### Verification

| Command or inspection                                                 | Observed result                                                                                                             |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm ci --offline --no-audit --no-fund`                               | Clean install passed with 141 packages. npm warned about the optional fsevents install script. No live npm audit ran.       |
| `npm run format` and `npm run check`                                  | Passed formatting, lint, type checking, all 10 Node tests and Vite production build                                         |
| `npm run build:demo`                                                  | Produced a separate self-contained HTML preview. Rendered and reviewed the six SVG vehicles.                                |
| `npm run check:discovery`                                             | Deno formatting, lint, type checking and three discovery tests passed                                                       |
| `npm run dev`                                                         | Sandbox denied listening on 127.0.0.1 port 5173 with EPERM                                                                  |
| `npm run test:e2e`                                                    | Chrome aborted at application startup before any browser assertions. Actual interaction and viewport checks are unverified. |
| Python TOML parse and static migration checks                         | Local config parsed. Checked RLS and revocations for all 21 tables in the file. No SQL execution.                           |
| `docker version`                                                      | Access to the local Docker socket denied                                                                                    |
| `npm run db:start`, `db:reset`, `db:test`, `db:types` in offline mode | CLI unavailable in the npm cache. Registry DNS was blocked. Reset, pgTAP execution and generated types remain outstanding.  |

### Next task

Run the browser checks and disposable local Supabase verification with a working Chrome session,
Docker and CLI. Confirm the generated schema and address any failures before marking Phase 1
verified. Phase 2 will implement individual accounts, scoped authorization and fleet administration.
T01–T35 and company sign-off remain open. No push of Phase 1 or deployment has been performed.

## Phase 2 · Accounts and fleet administration · 29 December 2026

**Implemented for local review. T01–T06 remain open pending live verification.**

### Changes

- FR01–FR03 now have individual sign-in, first-password change, logout and session handling, admin
  account creation, reset, role and site scope, disable, and paginated fleet management. The demo
  simulates edits and first sign-in. The local Supabase mode uses authenticated reads and
  server-only writes. Deployment remains locked. The provisional checklist is unchanged.
- Migration `0002_authorization.sql` adds active periods, versions, assignment cancellation,
  credential state, a staff request counter, read policies, a protected audit trail and restricted
  transactional functions. It includes checks for current sessions, roles, ownership, assignment
  overlap, retries, stale versions and loss of admin access. No migration was applied here.
- Three POST Edge Functions implement `admin-users`, `change-password` and `fleet-mutate`. They
  verify the caller with Auth, limit request sizes, validate inputs and use service-only
  `staff_context`, `begin_provision`, `admin_change_scope`, `password_begin`, `password_finish`,
  `account_remediation` and `fleet_mutate`. Credential changes can require administrator recovery if
  Auth and the database disagree.
- Added rollback-only pgTAP fixtures and a separate local integration test using non-service access
  tokens for permission assertions. T04 inspection creation, T05 evidence and export endpoints will
  need further tests in the phases introducing those endpoints.

### Verification

| Command or inspection                                                          | Observed result                                                                                                                                                          |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm ci --offline --no-audit --no-fund`                                        | 145 packages installed. Optional fsevents script warning. No live registry audit.                                                                                        |
| `npm run format`, `npm run check`                                              | Formatting, lint, 28 Node tests, strict TypeScript and production build passed. Includes mock Edge and static SQL checks.                                                |
| `deno fmt supabase/functions`, `npm run check:edge`                            | Deno formatting, lint and type checks passed for three entry points using locally installed dependencies.                                                                |
| `npm run build:demo`, `node --check` on extracted script                       | Standalone HTML built. Module syntax passed. Checked for expected UI strings, external resource tags and privileged credential markers.                                  |
| `bash -n scripts/bootstrap-local.sh`, `node --check scripts/local-fixture.mjs` | Passed syntax checks. No administrator provisioned.                                                                                                                      |
| Python TOML parse and pgTAP plan counts                                        | Verified the local API schema, enrollment settings and JWT settings. 12 foundation and 29 authorization assertions defined. No SQL execution.                            |
| `npm run check:discovery`                                                      | Formatting, lint, type checking and 3 discovery tests passed.                                                                                                            |
| `npm run test:e2e`                                                             | Chrome closed during startup with TargetCloseError before assertions. Four browser widths and interactions remain unverified.                                            |
| `npm run db:check`, `npm run test:local` in offline mode                       | CLI unavailable in cache. Stack startup and status failed. Docker socket access denied. No clean reset, pgTAP, generated types or live Auth, Edge and REST verification. |
| `npm run sdk:local`                                                            | Registry DNS failed for the pinned Auth SDK. The SDK bundle and local pilot login remain unverified.                                                                     |

### Next task

Verify the local stack, browser and SDK using the [setup instructions](../README.md). Resolve any
failures before signing off T01–T06. Phase 3 will add server drafts, the provisional road checklist,
transactional submission and history. No production approvals, cloud changes or deployment.

## Phase 3 · Daily inspections · 29 December 2026

**Ready for local review. Live database and browser acceptance remain open.**

### Changes

- FR04–FR06 and FR08–FR12 now have assigned vehicle selection, a six-section road checklist,
  versioned saves, progress, validation, review and confirmation, a receipt, filtered history, print
  detail, defect events and additional-remark corrections. A network error keeps edits in memory.
  The supervisor can retry against the same draft. The standalone preview resets on reload. The
  production build remains locked.
- Migration `0003_inspection_rpc.sql` adds immutable submission, child, event and publication
  guards. It introduces six service-only RPCs for draft creation, saving, submission, defect review,
  corrections and version publication. Submission locks the draft, checks eligibility, driver,
  answers and evidence, and writes the reference, defects, audit and sync job together. A save
  replay uses the actor, draft ID, expected version and request hash.
- Migration `0004_seed_templates.sql` defines a private initializer with 27 demo-only items.
  `npm run db:demo` is the explicit local opt-in. No SQL was applied here.
- Edge routes include POST and PATCH on `inspection-draft`, plus POST on `submit-inspection`,
  `defect-update`, `correction` and `template-publish`. The browser reads through scoped REST
  queries. History shows 25 submissions per page. Detail shows up to the latest 100 corrections.
  Uploads and the Google worker remain deferred.

### Verification

| Command or inspection                                                       | Observed result                                                                                                                              |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci --offline --no-audit --no-fund`                                     | Installed 145 packages with the existing fsevents script warning. No online audit.                                                           |
| `npm run format`, `npm run check`                                           | Formatting, lint, strict TS, 39 Node tests and production build passed. Includes mock, server render and static migration tests.             |
| `deno fmt supabase/functions`, `npm run check:edge`                         | Formatting, lint and type checks passed for all eight entry points.                                                                          |
| `npm run build:demo`, extracted module `node --check`                       | Standalone HTML built. Module syntax passed. Checked workflow labels and absence of external script, Auth, database and Edge paths.          |
| `npm run check:discovery`                                                   | Formatting, lint, type checking and 3 discovery tests passed.                                                                                |
| TOML parse, `node --check scripts/activate-demo.mjs`                        | All eight JWT settings, disabled seed, public-only API schema and script syntax checked.                                                     |
| `npm run db:check`, `npm run db:demo`, `npm run test:local` in offline mode | CLI absent from cache. Local status unavailable. Docker API denied socket access. No reset, type generation, activation or live role checks. |
| `npm run sdk:local`                                                         | Registry DNS failure loading the pinned Auth SDK.                                                                                            |
| `npm run dev`, `npm run test:e2e`                                           | Loopback listen denied with EPERM. Chrome closed before either browser scenario started. No viewport or interaction sign-off.                |

### Remaining verification and next phase

T07–T12 and T16–T19 have mock coverage, 56 new rollback-only database assertions and an expanded
authenticated HTTP scenario including concurrent same-draft and competing-draft submissions.
Execution of the 97 total SQL assertions and authenticated requests is outstanding. The earlier
authorization gates also remain open. Follow the [local setup](../README.md) with Docker, registry
access and a working browser before signing off live behavior.

Phase 4 starts with mock evidence storage and a replay-safe Sheets worker. No owner grant, Google
connection, upload, deployment or production approval was made in this checkpoint.

## Phase 4 · Private evidence and Google register · 29 December 2026

**Local implementation ready for review. Live acceptance remains open.** This checkpoint uses
synthetic data and mocks. No provider account, remote database, actual grant or deployment was used.

### Changes

- FR07 adds inspection and item attachments, a synthetic sample image, camera and file inputs,
  conversion, verified previews, retries and explicit draft removal. A reopened draft can verify a
  previously bound file. The submitted record shows private previews and a separate register status.
- FR14 uses submission, correction and defect jobs from migration 0003. New migration
  `0005_sync_and_audit.sql` adds upload and worker leases, a provider-mode guard, folder mapping, an
  orphan review queue, private mocks and reconciliation state. It defines nine service-only RPCs.
  `photo_mutate` and `evidence_read` check sessions and scope. `drive_folder`, `mock_file` and
  `mock_sheet` isolate storage. `claim_sync_jobs`, `allocate_sheet_row`, `sync_packet` and
  `settle_sync_job` coordinate retries, annual row mappings, five machine-managed tabs and audit.
  SQL execution is still pending.
- The Edge API adds POST multipart, POST verification and DELETE on `upload-evidence`, authorized
  GET list or image on `evidence-content` and independently authenticated POST on `sync-worker`.
  Google calls run outside the submission transaction. A failed worker cannot undo a receipt.
- The [integration guide](INTEGRATIONS.md) covers the local worker, operator-only owner bootstrap,
  protected mapping import, scheduling, annual key comparison, recovery and reconnect. Mock mode and
  an authorized Google sandbox require separate disposable databases. No scheduled job was
  installed.

### Verification

| Command or inspection                                                      | Observed result                                                                                                                                                               |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci --offline --no-audit --no-fund`                                    | Installed 146 packages from cache, including pinned jpeg-js 0.4.4. Existing fsevents install-script warning. No online audit.                                                 |
| `npm run format`, `npm run check`                                          | Format check, lint, strict TypeScript, 59 Node tests and restricted production build passed.                                                                                  |
| `deno fmt supabase/functions`, `npm run check:edge`                        | Format, lint and checks of 11 function entry points passed. Deno also decoded a generated JPEG in a separate smoke test.                                                      |
| `npm run check:discovery`                                                  | Documentation formatting, discovery lint, typecheck and three tests passed.                                                                                                   |
| `npm run build:demo`, extracted module `node --check`                      | Standalone preview built. Module syntax, sample controls and absence of external scripts, provider calls and credential markers checked.                                      |
| TOML parse and `node --check` on setup, worker and reconciliation scripts  | Passed. Ten user functions require JWTs. Only the worker uses independent secret authentication.                                                                              |
| `npm run db:check`, `db:demo`, `test:local`, `sync:local` with offline npm | Supabase CLI missing from cache and local status unavailable. Docker also denied socket access. No reset, generated types, pgTAP execution, live HTTP or worker verification. |
| `npm run sdk:local`, `npm run dev`                                         | Registry DNS failed while loading the Auth SDK. Sandbox denied the loopback listener with EPERM.                                                                              |
| `npm run test:e2e`                                                         | Chrome exited with TargetCloseError before either scenario started. A separate launch also failed. No browser or device sign-off.                                             |

T13–T15 and T20–T22 have mock and static coverage for bounded images, upload recovery, scope
revocation, checksums, owner checks, retry intervals, stale results, RAW writes, row drift, replay
and reconciliation. The new 54 rollback-only database assertions bring the planned SQL count to 151.
All 151 still need execution. The authenticated HTTP scenario and browser scenario now include photo
access and locking. Execute these against a disposable local stack before acceptance.

### Remaining gates and next task

Owner approval, private Google sandbox tests, grant persistence, real quota checks, automatic
delivery, reconnect, recovery drills and earlier release gates remain open. The provisional 27-item
road form stays demo-only. Heavy equipment remains disabled. Phase 5 is the next separate checkpoint
for executive views, schedule snapshots, scoped reporting, audit and integration health.

## Phase 5 · Executive dashboard, reporting, audit and health · 29 December 2026

**Local implementation ready for review. Live database, Google and browser acceptance remain open.**
This checkpoint uses synthetic records and mocks. No cloud change, live deployment, billing or
company approval occurred.

### Changes

- FR11, FR13, FR15, FR16 and FR17 add an executive overview (`/executive`), defect follow-up queue
  (`/executive/defects`), scoped reports and CSV export (`/executive/reports`), senior read-only
  sync summary (`/executive/integrations`), admin integration health and retry controls
  (`/admin/integrations`) and admin filtered audit log (`/admin/audit`). `/executive/inspections`
  and `/admin/inspections` now include formula-safe CSV export. `Pilot.tsx` wires these routes for
  real local Supabase roles.
- Migration `0006_reporting_and_health.sql` adds `public.schedule_days` and
  `public.daily_schedule_snapshots` (both RLS-enabled with client access revoked and triggers
  preventing changes to past dates), four reporting/audit indexes, private sanitization/rate/scope
  helpers and six service-only RPCs: `capture_schedule_day` (gated by `demo_enabled()`),
  `executive_overview`, `report_export` (logs `report.export` audit entries), `audit_feed`,
  `integration_health_read` and `requeue_sync_job` (admin-only, logs `mirror.requeue`).
- Five new Edge Functions (`executive-overview`, `schedule-snapshot`, `report-export`, `audit-log`,
  `integration-health`) bring the total to 16; all five enforce `verify_jwt = true`, leaving
  `sync-worker` as the sole independently authenticated worker endpoint. Shared CSV escaping and
  validation live in `supabase/functions/_shared/reporting.ts`, and server-only metadata redaction
  lives in `supabase/functions/_shared/audit.ts` so secret regex markers stay outside the demo
  bundle.
- Added 42 rollback-only pgTAP assertions in `supabase/tests/database/reporting.test.sql` (193
  planned SQL assertions total), unit/Edge/render tests (`tests/unit/reporting.test.mjs`, updated
  `database.test.ts` and `render.test.mjs`), live HTTP coverage (`tests/integration/reporting.mjs`
  wired into `auth.test.mjs`, plus CSV/header support in `scripts/local-fixture.mjs`) and extended
  the 320 px browser route checks in `tests/e2e/navigation.test.mjs`.

### Verification

| Command or inspection                                                 | Observed result                                                                                                                               |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run format`, `deno fmt supabase/functions`, `npm run check`      | Format check, lint (0 warnings/errors), strict TypeScript, 65 Node tests and locked production build passed.                                  |
| `npm run check:edge`                                                  | Deno format, lint and type checks passed for all 16 Edge Function entrypoints.                                                                |
| `npm run build:demo` and demo bundle check                            | Standalone preview built. Verified expected headings/controls and absence of `GOOGLE_REFRESH_TOKEN`, `SERVICE_ROLE_KEY` and `sb_secret_`.     |
| `npm run check:discovery`                                             | Formatting (100-col), lint, typecheck and 3 discovery tests passed.                                                                           |
| TOML parse, pgTAP assertion count and `node --check`                  | Verified 16 functions (`sync-worker` sole `verify_jwt = false`), 42 assertions in `reporting.test.sql`, integration and fixture syntax valid. |
| `npm run test:e2e`                                                    | Chrome aborted during startup with `TargetCloseError` before assertions ran. Browser overflow and interaction checks remain unverified.       |
| `docker version` / `supabase` CLI / `npm run db:check` / `test:local` | Docker config access denied by sandbox and `supabase` CLI not installed. No reset, 193 pgTAP assertions, generated types or live HTTP ran.    |

T23–T25 and T35 have unit, mock Edge, static SQL and rollback-only pgTAP coverage; live execution
against a disposable local Supabase stack and a working Chrome session remains pending.

### Remaining gates and next task

All A01–A18 company decisions, clean blank form verification, heavy equipment deferral, private
Google sandbox consent/sync verification, live DB/pgTAP/Auth/REST/Edge execution, browser viewport
verification and production gates in sections 2, 17 and 20 remain open. Phase 6 is the next separate
checkpoint for mobile/desktop E2E verification, security/threat tests, backup/restore drills,
capacity measurements and UAT (T26–T35).

## Phase 6 · Hardening, backup/manifest tooling, capacity and UAT · 29 December 2026

**Local hardening checkpoint complete. Live database, Chrome, Google and owner gates remain open.**
Phase 5 (`f663b86`) was committed and pushed to `origin/main` before starting Phase 6. No cloud
resource, billing setting, live deployment or production approval changed.

### Changes

- Added [operations and backup runbook](OPERATIONS.md) covering daily/weekly/monthly ops cadence,
  free-tier encrypted logical backups, isolated restore drills, strict header/CORS rollout notes and
  incident playbooks (compromised account, OAuth revocation, Supabase pause, Drive full, row drift).
- Added [UAT checklist and T01–T35 matrix](UAT.md) clearly separating automated/mock coverage from
  pending live verification, with role-by-role manual walkthroughs and an external sign-off table.
- Added [evidence manifest tool](../scripts/backup/manifest.mjs) (`npm run manifest:create` and
  `npm run manifest:verify`) for SHA-256 + byte-count verification, rejecting symlinks, traversal
  and duplicates.
- Added [capacity and local CPU benchmark tool](../scripts/hardening/capacity-report.mjs)
  (`npm run report:capacity`) implementing Section 14 storage, egress, row and Sheets cell formulas
  with 70/85/95% alerts plus local CSV/sanitization latency timings.
- Added [hardening tests](../tests/unit/hardening.test.mjs) covering T26 (Sinhala Unicode in CSV,
  sanitization and SSR detail), T27 (Section 14 capacity scenarios and percentiles), T28 (network
  loss across save/submit/upload/export with no false success), T29/T33 (manifest tamper, missing,
  extra, traversal and symlink detection), T30 (`_headers`, `_redirects`, `src/` XSS/storage scan,
  CORS rejections) and T31/T32 (paused DB 503 and mid-flight 403 revocation).
- Updated [README.md](../README.md) and `package.json` with the Phase 6 status and new commands.

### Verification

| Command or inspection                                               | Observed result                                                                                                                                   |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run format`, `npm run check`                                   | Passed format check, lint (0 warnings/errors), strict TypeScript, 71/71 Node tests and restricted production build.                               |
| `npm run check:edge`                                                | Deno format, lint and type checks passed for all 16 Edge Function entrypoints.                                                                    |
| `npm run build:demo`                                                | Built standalone preview cleanly.                                                                                                                 |
| `npm run report:capacity`                                           | Local CPU only (not live SLA): 1,000-row CSV (244,506 B) p50 1.13 ms / p95 2.68 ms; 1,000 metadata sanitizations p50 1.11 ms / p95 1.99 ms.       |
| `npm run check:discovery`                                           | Passed (formatting 100-col, lint, typecheck and 3/3 discovery tests).                                                                             |
| `npm run test:e2e`, `db:check`, `test:local`, live Google, real UAT | Not re-run here / blocked by sandbox (Chrome `TargetCloseError`, Docker config denied, `supabase` CLI absent, no owner Google/cloud credentials). |

Capacity formulas confirm 30 and 50 vehicles/day stay under the 15 GB shared Drive estimate in year
1 (1.64 GB and 7.30 GB before Gmail/backups), while 100 vehicles/day × 3 photos × 250 KB reaches
27.38 GB/year (`critical_95`, 182.5%). Actual Supabase `pg_total_relation_size`, egress and Drive
space must be measured on live pilot data.

### Remaining gates and next task

**Production launch remains NO-GO** pending sections 2, 17 and 20: company approval of A01–A18,
verified blank road and equipment forms, working Chrome E2E run, clean local Supabase reset with all
193 pgTAP assertions and `test:local`, owner-authorized private Google sandbox test (consent,
sustained refresh, Drive/Sheets sync, reconnect), isolated backup/restore drill, manual UAT and
explicit owner authorization for Phase 7 (Deployment and handover).

## Live local stack and browser verification · 29 December 2026

**Local Supabase (`0001`–`0006`), all 193 pgTAP assertions, live HTTP integration, mock sync worker
and desktop inspection of all 16 demo routes passed.**

### Bugs found and fixed live

- **Browser UI polish (Chrome inspection across all 16 routes)**: added an inline SVG favicon in
  `index.html` (eliminates `favicon.ico` 404), raised `.reporting-page .report-filters` specificity
  in `src/styles/reporting.css` (fixes vertically stacked desktop filter bars) and added missing
  `name`/`id` attributes in `WorkspaceLayout.tsx`, `Fleet.tsx` and `Executive.tsx`.
- **GoTrue email login config**: flipped `[auth.email] enable_signup = true` in
  `supabase/config.toml` (keeping `[auth] enable_signup = false` so public signup remains blocked)
  and updated `tests/unit/database.test.ts`.
- **Local Edge gateway ES256 check**: added `--no-verify-jwt` in `scripts/local-worker.mjs` because
  GoTrue `v2.186.0` signs ES256 tokens rejected by local Edge Runtime `v1.70.0`; every handler
  independently validates callers via `GET /auth/v1/user` or `x-worker-secret`.
- **PostgREST 14.3 SQLSTATE behavior**: moved `P0409`/`P0422` handling above the HTTP `>= 500` check
  in `handler.ts` and switched application conflicts from `40001` (which PostgREST retried until
  timeout) to `PT409` across migrations `0002`, `0003`, `0005` and `0006` plus all four pgTAP
  conflict suites (`handler.ts` still maps both `PT409` and `40001` to `409`). Updated
  `tests/unit/edge.test.ts` to match real PostgREST status codes (`403` for `42501`, `500` for
  `P0xxx`).
- **Password rate-limit starvation**: split `password_calls` (5/min) from `calls` (40/min) in
  `private.staff_limits` inside `0002_authorization.sql` so an admin reset right after inspection
  activity does not hit `429` during `change-password`.

### Verification

| Command or inspection                                                 | Observed result                                                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm run db:reset`                                                    | Clean reset applied migrations `0001`–`0006` on local Postgres 17.                                     |
| `npm run db:test`                                                     | Passed **193/193** pgTAP assertions across 5 suites (0.04s).                                           |
| `npm run db:types`                                                    | Generated `src/types/database.generated.ts` (34,390 bytes); passes strict `tsc --noEmit`.              |
| `npm run db:demo`                                                     | Activated provisional road checklist and mock adapter in local DB only.                                |
| `npm run test:local`                                                  | Passed live Auth, RLS, Edge, concurrent submits, photo lock, reporting, CSV, audit and health (4.98s). |
| `npm run sync:local` and `npm run reconcile:local`                    | Mirrored `{ done: 3, retry: 0, dead: 0, stale: 0, repaired: 0 }`; reconcile returned all zeroes.       |
| `npm run format`, `npm run check`, `npm run check:edge`, `build:demo` | Passed (0 lint warnings/errors, **71/71** Node tests, 16 Edge Functions, locked prod + demo builds).   |
| Live Chrome inspection (`http://127.0.0.1:5173/`)                     | All 16 desktop routes + `/login` and `/supervisor` at 375 px loaded with zero JS runtime errors.       |
| Headless `npm run test:e2e`, live Google sandbox, restore drill       | Still open (sandbox Chrome aborts; no real Google/cloud credentials or owner authorization yet).       |

### Pending user/owner decisions

- Confirm login UX preference (email + password vs. username/employee ID for supervisors, session
  persistence on refresh) and fleet write policy (Admin-only vs. Admin + Senior executive).
- Production launch remains **NO-GO** pending A01–A18 approvals, real Google sandbox tests, restore
  drill, manual UAT, wiring production Auth SDK (replacing locked `src/main.tsx` prod gate) and
  explicit owner authorization for Phase 7.

## Fleet assets and Admin-only lock · 29 December 2026

**Implemented and verified live on local Supabase (`0001`–`0007`, 213/213 pgTAP assertions).** Zero
real plate numbers, serial numbers or client fleet files were added to Git.

### Changes

- Forward migration `0007_fleet_assets_and_admin_lock.sql` adds `public.asset_type`, `fleet_code`,
  `serial_no`, `year_of_manufacture`, `identifier_status`, nullable `registration` with partial
  unique indexes, server-derived `category` (`road`, `trailer`, `equipment`) and
  `vehicle_fleet_code_snapshot` on inspections and schedule snapshots.
- Locked `staff_context('fleet-mutate')`, `fleet_mutate`, Edge `handler.ts` and `canManage()`
  strictly to `admin`. Senior executives now see a read-only **Fleet directory** on
  `/executive/vehicles` with zero write buttons.
- Updated `contracts.ts`, `Directory.tsx`, `records.ts`, `demo.ts`, `auth/api.ts`,
  `inspections/remote.ts`, `inspections/demo.ts` and `reporting/demo.ts` for all six asset types,
  optional plates, serial numbers, fleet codes, years and server-enforced non-road draft blocking.
- Added [scripts/fleet/import-assets.mjs](../scripts/fleet/import-assets.mjs)
  (`npm run fleet:import`) with outside-Git path guard, RFC 4180 parsing, duplicate/year/identifier
  validation, dry-run summary and replay-safe local apply via `fleet-mutate`.
- Added `supabase/tests/database/fleet_assets.test.sql` (20 assertions) and
  `tests/unit/fleet-import.test.mjs`, updated `authorization.test.sql`, `database.test.ts`,
  `edge.test.ts`, `management.test.ts`, `render.test.mjs` and `tests/integration/auth.test.mjs`.
  Regenerated `src/types/database.generated.ts` from live local Postgres 17.

### Verification

| Command or inspection                                           | Observed result                                                                                       |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `npm run format`, `npm run check`, `check:edge`, `build:demo`   | Passed (0 warnings/errors, **75/75** Node tests, 16 Edge Functions, locked prod + demo builds).       |
| `npm run db:reset`                                              | Clean reset applied migrations `0001`–`0007` on local Postgres 17.                                    |
| `npm run db:test`                                               | Passed **213/213** pgTAP assertions across 6 suites (0.07s).                                          |
| `npm run db:types` and `tsc --noEmit`                           | Regenerated `src/types/database.generated.ts`; typecheck passed below.                                |
| `npm run test:local` and `npm run sync:local`                   | Passed live (6.47s), incl. senior `403` fleet block & forklift creation; sync `{ done: 3, dead: 0 }`. |
| Privacy scan on Git diff (zero real plates/serials/fleet codes) | Passed below.                                                                                         |
| Remaining open gates                                            | Missing/duplicate fleet fields, site grouping, non-road checklists, user list, login UX, Google test. |

## Next task

Confirm with Seascape: missing plate for pending unit, duplicate row confirmation, site grouping for
multi-type depots, clean blank checklists for trailers/forklifts/loaders, employee list and daily
schedule rules. Import the private fleet CSV outside Git with `npm run fleet:import` (dry-run first)
once confirmed, then complete remaining launch gates (Google sandbox, restore drill, UAT, production
Auth SDK wiring) before authorizing Phase 7 deployment.

## Persistent sessions and dual Email / Employee ID sign-in · 29 December 2026

**Implemented and verified live on local Supabase (`0001`–`0008`, 17 Edge Functions).**

### Changes

- Forward migration `0008_dual_login_and_session.sql` adds `public.profiles.employee_code`
  (normalized uppercase check, partial unique index, explicit column `select` grant to
  `authenticated`), `private.login_limits` (RLS enabled, all client/service roles revoked),
  service-only `public.resolve_employee_login(text, text)` (30/min IP hash & 8/min code limits),
  duplicate `employeeCode` check in `begin_provision`, and `employee_code` create/update + lockout
  guard for `@auth.seascape.invalid` accounts in `admin_change_scope`.
- Added `supabase/functions/sign-in/index.ts` (17 Edge Functions total; `verify_jwt = false` in
  `supabase/config.toml`), updated `contracts.ts` (`employeeCode`, `externalEmail`,
  `employeeSignIn`, dual-login `accounts`), and updated `handler.ts` for uniform
  `401 INVALID_CREDENTIALS` Employee ID sign-in plus email-optional provisioning.
- Updated `scripts/local-auth.ts` (`persistSession: true`, `storageKey: "seascape.fleet.auth"`, dual
  login via GoTrue or `/functions/v1/sign-in` + `setSession`), `Pilot.tsx` (mount-time session
  restoration preserving deep routes and clean revoked-session sign-out), `Credentials.tsx`
  (`Email or Employee ID`, `type="text"`, `autoComplete="username"`), `DemoApp.tsx`, `api.ts`,
  `records.ts`, `demo.ts`, `Directory.tsx` and `scripts/local-fixture.mjs`.
- Added `supabase/tests/database/dual_login.test.sql` (17 assertions) and expanded
  `database.test.ts`, `edge.test.ts`, `management.test.ts`, `render.test.mjs` and
  `tests/integration/auth.test.mjs`.

### Verification

| Command or inspection                                               | Observed result                                                                                   |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `npm run format` and `npm run check`                                | Passed (0 warnings/errors, **79/79** Node tests, `tsc --noEmit`, locked production build).        |
| `npm run check:edge` and `npm run build:demo`                       | Passed (17 Edge Functions formatted, linted and type-checked; demo preview built).                |
| `npm run sdk:local`                                                 | Passed (bundled 20 modules to `.local-sdk/auth.js`, 186.53 KB).                                   |
| `npm run db:reset`                                                  | Clean reset applied migrations `0001`–`0008` on local Postgres 17.                                |
| `npm run db:test`                                                   | Passed **230/230** pgTAP assertions across 7 suites (0.06s).                                      |
| `npm run db:types` and `npm run typecheck`                          | Regenerated `src/types/database.generated.ts`; `tsc --noEmit` passed.                             |
| `npm run db:demo`, `npm run test:local` and `npm run sync:local`    | Passed live (7.06s), incl. dual & ID-only sign-in + password change; sync `{ done: 3, dead: 0 }`. |
| `npm run check:discovery`                                           | Passed (9 files formatted, lint/typecheck OK, **3/3** Deno discovery tests).                      |
| `npm run test:e2e`, interactive `dev:pilot` browser refresh, Google | Not run here (headless Chrome sandbox issue; real Google sandbox and UAT still require sign-off). |

## Production Auth client wiring (Phase 7 prep) · 29 December 2026

**Implemented and verified locally with synthetic build config.** Production remains NO-GO pending
company approvals, real cloud setup and owner authorization.

### Changes

- Installed exact-pinned `@supabase/auth-js@2.90.1` in `package.json` and `package-lock.json`.
- Created shared `src/features/auth/client.ts` (dual Email / Employee ID login, persisted session
  via `seascape.fleet.auth`, no direct browser storage APIs in `src/`).
- Added `isPublicKey` and `productionConfig` in `src/features/auth/provider.ts` (keeps `localConfig`
  strictly loopback; production accepts only exact `https://<project>.supabase.co` origins with
  `sb_publishable_*` or `anon` keys).
- Wired `src/main.tsx` to load `./features/auth/client` + `./features/auth/Pilot` for both
  `dev:pilot` (no Deno pre-bundle needed) and validly configured production builds while keeping
  unconfigured builds locked at `<AuthLayout />` (`"Sign-in is unavailable"`).
- Added `applySupabaseCsp` and `securityHeadersPlugin` in `vite.config.ts` so `public/_headers`
  stays `connect-src 'self';` in Git and `dist/_headers` allows only the exact approved Supabase
  origin when building with valid production config.
- Updated `package.json` (`dev:pilot`), `.env.example`, `README.md`, `docs/OPERATIONS.md`,
  `docs/DECISIONS.md`, `tests/unit/edge.test.ts` and `tests/unit/render.test.mjs`.

### Verification

| Command or inspection                                               | Observed result                                                                             |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `npm install --save-exact @supabase/auth-js@2.90.1`                 | Added 2 packages cleanly (`@supabase/auth-js@2.90.1`, `tslib`).                             |
| `npm run format`, `npm run check`, `npm run build:demo`             | Passed (0 warnings/errors, **81/81** Node tests, `tsc --noEmit`, prod + demo builds).       |
| `npm run check:discovery`                                           | Passed (9 files formatted, lint/typecheck OK, **3/3** Deno discovery tests).                |
| `npm run check:edge`, `npm run db:test`, `npm run test:local`       | Not re-run here (no SQL, Edge Function or migration files changed).                         |
| `npm run test:e2e`, live cloud project, Google sandbox, real deploy | Not run (headless Chrome sandbox issue; no cloud resources or deployments were authorized). |

## Remote fleet import mode (Phase 7 prep) · 29 December 2026

**Implemented and verified locally with mocked HTTPS responses.** Zero real fleet identifiers,
plates, names, signatures or client documents were committed to Git.

### Changes

- Updated [scripts/fleet/import-assets.mjs](../scripts/fleet/import-assets.mjs) with exported
  `resolveImportTarget` and `applyAssets` supporting `--remote --confirm-host=<project>.supabase.co`
  alongside strict default loopback mode. Rejects non-Supabase/HTTP URLs, mismatched confirm hosts,
  `service_role` keys/tokens, missing env vars and `--allow-temp` with `--remote`; reports created
  vs. replayed site and vehicle counts.
- Added unit tests in `tests/unit/fleet-import.test.mjs` covering local/remote target guards,
  `service_role` rejection, exact host confirmation, idempotent replay counts and single-origin
  requests.
- Logged redacted client responses (site grouping decisions, Homagama plate received outside Git,
  legible Forklift 31-item & Loader 14-item forms, S-Lon road PDF) in `docs/DECISIONS.md`.

### Verification

| Command or inspection                                              | Observed result                                                                      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `npm run format` and `npm run check`                               | Passed (0 warnings/errors, **83/83** Node tests, `tsc --noEmit`, locked prod build). |
| `npm run check:discovery`                                          | Passed (9 files formatted, lint/typecheck OK, **3/3** Deno discovery tests).         |
| `npm run check:edge`, `npm run db:test`, `npm run test:local`      | Not re-run here (no SQL, migration or Edge Function files changed).                  |
| `npm run build:demo`                                               | Not re-run here (no UI files changed).                                               |
| Privacy check (no real plate/names/client images in repo diff)     | Passed (`0` matches in `git diff`).                                                  |
| Remote live apply, `npm run test:e2e`, Google sandbox, real deploy | Not run (no live cloud project or deployment authorized yet).                        |

## Deduplicated docs and provisional Forklift/Loader checklists (`0009`) · 29 December 2026

**Implemented locally (`demo_only = true`, zero client PII in Git).** Duplicate sections in
`docs/DECISIONS.md` and `docs/PROGRESS.md` removed; duplicate Loader image and S-Lon road PDF not
re-seeded.

### Changes

- Added [docs/demo-forklift-v1.json](demo-forklift-v1.json) (31 items, 4 sections, `good_bad_na`,
  `hours`, Shift/Fuel/Technician) and [docs/demo-loader-v1.json](demo-loader-v1.json) (14 items,
  `yes_no_na`, `hours`, inverted polarity on `eq.unusual_noises`).
- Forward migration `0009_equipment_templates.sql` adds `checklist_templates.answer_style` and
  `meter_type`, `checklist_items.invert_polarity` and `review_note`, `inspections.shift`,
  `meter_hours`, `fuel_level` and `technician_name`, `public.asset_type_templates` (with RLS and
  trigger), updated `private.eligible`, `create_draft`, `save_draft` and operator-only
  `private.install_equipment_demos()`.
- Updated `scripts/activate-demo.mjs`, `supabase/functions/_shared/inspections.ts`,
  `src/features/inspections/{model,remote,Editor,Detail,Pages,demo}.ts(x)`,
  `src/features/templates/Checklist.tsx`, `src/features/administration/{Directory,demo}.ts(x)`.
- Added `supabase/tests/database/equipment_templates.test.sql` and expanded unit tests in
  `database.test.ts`, `inspection.test.ts` and `render.test.mjs`.

### Verification

| Command or inspection                                            | Observed result                                                                               |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `npm run format`, `npm run check`, `check:edge`, `build:demo`    | Passed (0 warnings/errors, **85/85** Node tests, 17 Edge Functions, prod + demo builds).      |
| `npm run db:reset`, `npm run db:test`, `npm run db:types`        | Migrations `0001`–`0009` applied; **247/247** pgTAP assertions (8 suites); types regenerated. |
| `npm run db:demo`, `npm run test:local`, `npm run sync:local`    | Passed live (18.58s); road, forklift & loader enabled; sync `{ done: 3, dead: 0 }`.           |
| `npm run check:discovery` and privacy scan on `git diff`         | Passed (11 files formatted, **3/3** Deno tests, `0` duplicate headings, `0` privacy hits).    |
| `npm run test:e2e`, real Google sandbox, production cloud deploy | Not run (headless Chrome sandbox issue; cloud setup and production approval still pending).   |

## Live Templates viewer & Supervisor empty-state polish · 29 December 2026

- Updated the Supervisor empty state in `src/features/inspections/Pages.tsx` to cover both vehicles
  and equipment with actionable guidance.
- Added database-backed read-only [LiveTemplates.tsx](../src/features/templates/LiveTemplates.tsx)
  (RLS-scoped PostgREST reads, zero demo JSON bundled into production), added `api.templates()` in
  `src/features/auth/api.ts`, and wired `/supervisor/checklist` and `/admin/templates` in
  `src/features/auth/Pilot.tsx`.
- Added SSR unit coverage in `tests/unit/render.test.mjs`. Verified live Chrome `dev:pilot` login
  redirect, form fields and `401 INVALID_CREDENTIALS` response on `POST /functions/v1/sign-in`.
- Note: local Kong adds `access-control-allow-origin: *` in front of local Edge Functions; verify
  exact `Access-Control-Allow-Origin` on the live Supabase project before production launch.
- Checks: `npm run format && npm run check` passed (0 warnings/errors, **86/86** Node tests,
  `tsc --noEmit`, locked prod build) and `npm run check:discovery` passed (**3/3** Deno tests);
  DB/Edge/E2E not re-run here (no SQL or Edge Function changes).
