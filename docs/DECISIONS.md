# Seascape Fleet decision log

## 29 December 2026 · Discovery

The project owner confirmed an empty starting repository and requested one phase per checkpoint. No
company policies have been approved. The owner authorized the 27 provisional road items for a
synthetic demo and directed that equipment remain disabled. The
[implementation plan](../IMPLEMENTATION_PLAN.md) defines the requirements. C01–C11 describe the
reported process. They do not approve the specific rules below.

**Production is blocked.** Section 2 requires explicit company decisions on A02, A03, A04, A06, A07,
A10, A11, A15, A16 and A17 plus written acceptance of free-tier risk under A18. Resolve the other
questions before enabling affected behavior. All decisions below are pending company review.

## Owner review

| ID  | Topic             | Demo proposal                                                                                        | Question for Seascape                                                                          | Status  |
| --- | ----------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------- |
| A01 | Fleet and sites   | One site with synthetic road vehicles.                                                               | How many sites and vehicles of each type will join the pilot?                                  | Pending |
| A02 | Inspection day    | One check per active assigned vehicle per Colombo calendar day.                                      | Which days, holidays, shifts or trips count? What is the cutoff and who grants exemptions?     | Pending |
| A03 | Assignments       | Supervisors cover assigned vehicles. Juniors see their sites. Seniors and admins see all sites.      | Who assigns vehicles, handles relief shifts and grants cross-site access?                      | Pending |
| A04 | Photos            | Photos are optional. Each defect needs a remark. Allow up to five photos of 2 MiB each.              | Which items or defects require evidence? What detail, size and count are essential?            | Pending |
| A05 | Mileage           | Leave kilometres blank if unavailable. Otherwise enter a whole number of zero or more.               | When is mileage mandatory? How should missing readings and equipment hours be handled?         | Pending |
| A06 | Sign-off          | Select the driver. The signed-in supervisor confirms the check. A checker is optional.               | Is a driver required? Who must sign or co-sign, and which approvals must stay on paper?        | Pending |
| A07 | Approved forms    | Use 27 provisional road items. Keep heavy equipment disabled.                                        | Can you supply clean blank forms and confirm item wording, Sinhala labels and allowed answers? | Pending |
| A08 | Defect handling   | Open, under review, resolved, then closed. Company staff determine vehicle fitness.                  | Which defects are critical? Who escalates, resolves, closes and decides vehicle use?           | Pending |
| A09 | Late reports      | The server sets today's local date. Supervisors cannot backdate a check.                             | Who may record a late or paper inspection and how should the original date be verified?        | Pending |
| A10 | Retention         | Keep submitted records and evidence. Never delete them automatically.                                | What retention periods, incident holds, archive locations and privacy rules apply?             | Pending |
| A11 | Employee access   | Admins create individual accounts and verify identity for resets. Supervisors see their own history. | How many people need access by role? Do they have individual emails? Who verifies resets?      | Pending |
| A12 | Language          | English controls and Unicode remarks. Add Sinhala labels after verification.                         | Who can verify translations? Does the pilot require bilingual controls or just item labels?    | Pending |
| A13 | Connectivity      | Use an online browser. A failed request must be visible and retryable.                               | Which phones and browsers are used? Where is coverage weak and who manages paper fallback?     | Pending |
| A14 | Central register  | Mirror records to one private workbook per year. Keep the database authoritative.                    | Who may view the register, edit analysis copies or export reports? Which columns are required? | Pending |
| A15 | Account ownership | The demo uses simulated files. A dedicated company account would own the live records.               | Which roles control recovery, two-factor authentication, consent and access to each service?   | Pending |
| A16 | Photo integrity   | Store compressed JPEG or PNG with a checksum and audit trail.                                        | Is a compressed copy sufficient? When must originals be kept and who verifies legibility?      | Pending |
| A17 | Corrections       | Keep the original. A senior can append a reasoned correction. No void or reopen action.              | Can admins also correct records? Which fields, approvals and replacement rules are allowed?    | Pending |
| A18 | Cost and recovery | Use free plans with manual backup and paper fallback. No automatic upgrades.                         | Who accepts free plan limits and outages in writing, runs backups and approves future costs?   | Pending |

## Details that affect implementation

- **A01 and A03**. Use two fictitious sites in authorization tests even though the demonstration
  uses one. Test a vehicle transfer and verify that prior records keep their original site. No
  executive access to drafts by default.
- **A02 and A09**. Preserve the expected vehicles for each day. If no schedule exists, report
  submissions only. Confirm treatment of a draft open at midnight, weekends, holidays and changes of
  assignment during the day.
- **A06 and A07**. Confirm whether driver selection is required and what the checker records. A
  checkbox does not replace a paper signature. The [road checklist](demo-road-v1.json) preserves the
  English transcription. Verify "Grease Jack" and every N/A rule against a clean blank form. No
  answers are selected. Equipment needs its own readable form and answer choices.
- **A15 and A18**. The supplied Google address identifies a proposed account. Recovery custody,
  delegated access, available storage and consent remain unverified. Confirm company control of
  GitHub, Supabase, Cloudflare and Google. Discuss the proposed 24-hour loss window and
  next-business-day recovery target. Neither is guaranteed.
- **A17**. Section 2 mentions a senior while sections 4.1 and 8.4 also include an admin. Keep the
  narrower demo proposal pending an explicit company decision.

## Approval history

No company approvals recorded. For each decision, append the ID, agreed wording, effective date,
approving role and an internal approval reference. Update its status above. Keep the original
authorization with the company. Record later changes separately so prior decisions can be traced.

## 29 December 2026 · Phase 1 implementation choices

These choices apply to the engineering preview only. All 18 company decisions remain open.

- `npm run dev` explicitly selects demo mode. The six illustrated road vehicles and statuses are
  static examples for checking the layout, search and filters. The preview date is formatted for
  Colombo. No schedule, employee account, submission, digital attestation or vehicle fitness
  decision is created.
- The read-only preview supports three layouts, with one executive layout shared by junior and
  senior roles. It has no authorization function. The regular build omits sample records and shows a
  locked page. Real sign-in and scope checks start in Phase 2.
- With local sockets blocked, a separate file-openable preview supports visual review. It contains
  no credentials or persistent storage. Production remains online-only.
- The initial migration denies all client access until policies are added. Seed execution stays off.
  A separate transactional test uses two sites and disposable authorization fixtures. Heavy
  equipment remains disabled.
- The available local package cache supported Node tests and Puppeteer Core. Vitest, React Testing
  Library, Playwright and the Supabase CLI were unavailable locally. Revisit the planned test stack
  when registry access is available. Use the pinned CLI for local reset and type generation. Do not
  fabricate database types.

## 29 December 2026 · Phase 2 engineering decisions

These rules are local test assumptions. The company has yet to approve A01–A18.

- The editable preview holds only synthetic records in memory. A separate development mode connects
  to loopback Supabase and has no workspace selector. No cloud URL is accepted. The standard build
  stays locked. The provisional road list remains read-only.
- For A03, local assignment dates are inclusive in Colombo. Concurrent assignments on the same
  vehicle are rejected. Cancel a current assignment before transferring its vehicle. Preserve
  cancelled rows and prior values in audit history. Supervisors retain their own submitted history
  after transfer. Junior access to historical records uses the captured site.
- Administrators manage users and site membership. Senior executives can edit the fleet and see
  active supervisors for assignments. Self-administration is blocked in these flows. No public
  enrollment, invitations or automatic reset email. A11 still requires company approval.
- Limit operational reads to an active database profile with a current Auth session. Require fresh
  sign-in after password change. Keep browser session and query data in memory. Reserve an account
  creation key before calling Auth. Never replay temporary credentials. On a lost creation response,
  inspect Auth and the profile, then reset after identity checks. A ban or incomplete profile may
  require privileged operator remediation. Retain the audit trail.
- The SDK for local sign-in is pinned separately in `scripts/local-auth.ts` and bundled by Deno.
  Registry access was unavailable in the development sandbox. The regular frontend checks use the
  provider interface and mocks. Validate the SDK, live Auth and database-generated types before
  treating this as an operational login.

## 29 December 2026 · Phase 3 engineering decisions

All company decisions remain pending. The changes below are limited to local testing.

- A02, A03 and A09 use one daily submission per vehicle on the database's Colombo date. Separate
  draft IDs may coexist. The first successful submission occupies the slot. An expired draft or
  revoked assignment cannot be saved or finalized. Submitted history keeps its original site.
- A04–A07 use a required driver at submission, optional whole kilometres, a supervisor confirmation,
  all 27 road answers and a nonempty remark for each defect. Blank drafts have no selected answers.
  No signature, checker approval or vehicle fitness judgment is implied. Photos are deferred. An
  incomplete reservation or mandatory photo rule blocks submission.
- Migration 0004 defines an operator-only initializer. The local setup command or an isolated
  rollback test explicitly invokes it. Database reset alone leaves the provisional form inactive.
  Template publication is limited to subsequent demo road versions. A draft retains its original
  version. Equipment remains disabled and unverified translations stay blank.
- A08 follows Open → Under review → Resolved → Closed with a note at each step. A17 follows the
  narrower discovery decision. Only a senior executive may append a correction, restricted to
  additional remarks with a reason. No changes to items, backdating, voiding or replacement.
- The standalone preview uses temporary synthetic records, including two saved draft examples and
  two submitted examples. References in that preview expire on reload. Only the separate database
  path is designed to persist records and enqueue sync. No Google calls are made.

## 29 December 2026 · Phase 4 engineering decisions

The A01–A18 approvals are still open. These choices apply to isolated synthetic testing.

- **A04 and A16** remain provisional. Up to five optional photos may refer to one checklist item
  each or to the whole inspection. The browser re-encodes JPEG or PNG to JPEG, longest edge at most
  1920 pixels, accepted output at most 2 MiB. SHA-256 covers the uploaded bytes. The original is
  never sent separately. Confirm readability and the original-file policy before use.
- **A10** remains open. Removal is restricted to drafts. Queue any bound file for operator review
  and keep all submitted evidence. No automated Drive deletion or archival runs.
- **A14** uses one private annual register with five machine-managed tabs. Each row starts with its
  unique key. All values are written literally. No Drive link or file ID is written to a Sheet. A
  failed provider job cannot reverse a submitted inspection. Reconciliation checks stable keys
  before making a repair. A mismatched key requires a human decision.
- **A15 and A18** remain open. The preview uses memory. Local Supabase uses persistent private
  mocks. A database has one provider mode and requires explicit demo activation. The Google code is
  available for an owner-authorized isolated test only. It requires the designated account, per-file
  consent, private files and an explicitly registered workbook. No real consent, scheduling, billing
  or deployment was authorized or performed.

## 29 December 2026 · Phase 5 engineering decisions

All company decisions remain open. These choices apply to local testing and review only.

- **A02 and A09 (schedule snapshots)**. An explicit `schedule_days` header distinguishes an
  operating day, weekend, holiday or exempt day from an unconfigured date. When no header exists for
  a site-day, the dashboard reports submitted inspections only and shows no compliance ratio. Past
  schedule rows and snapshots are locked against updates and deletes by trigger. Provisional
  schedule capture stays behind `private.demo_enabled()` and requires senior or admin role.
- **A08 and A17 (defect queue)**. The executive defect view lists submitted-inspection defects
  through RLS-scoped reads and reuses the existing append-only transition endpoint
  (`Open → Under
  review → Resolved → Closed`). No vehicle fitness certification is inferred from
  submitted checks.
- **A14 and A15 (CSV exports and health)**. CSV exports use RFC 4180 quoting with leading formula
  trigger neutralization (`=`, `+`, `-`, `@`, tab, CR, LF, including after whitespace, BOM, NBSP or
  zero-width space), cap date spans at 93 days and rows at 1,000, report truncation explicitly and
  log each export in `audit_logs` (`report.export`).
- **A16 and A18 (audit and capacity)**. `audit_logs` and `sync_jobs` remain closed to direct client
  reads. The admin-only `audit-log` endpoint redacts sensitive keys and secret/email patterns in
  both PostgreSQL and Edge code. `integration-health` gives seniors a read-only count/storage
  summary without job IDs or workbook periods, while administrators see retryable jobs and are the
  only role permitted to requeue dead or retry jobs. Capacity meters show 70/85/95% thresholds
  against free-tier reference limits with no automatic upgrades or deletions.

## 29 December 2026 · Phase 6 engineering decisions

All company decisions remain open. Production remains NO-GO.

- **T30 (camera Permissions-Policy)**. Keep
  `Permissions-Policy: camera=(), geolocation=(),
microphone=()` in `public/_headers`. Photo
  attachment uses standard `<input type="file">` with optional `capture="environment"` (OS picker,
  not `getUserMedia`). Update `connect-src` in `public/_headers` only to the exact approved
  `https://<project>.supabase.co` origin during owner-authorized deployment.
- **T29 and T33 (evidence manifest)**. `scripts/backup/manifest.mjs` rejects symlinks, path
  traversal, duplicate entries and invalid hashes, and checks both SHA-256 and byte counts. Real
  dumps, manifests and evidence copies remain encrypted outside Git with custodian-separated keys.
  Google Sheets mirrors are not backups.
- **T27 and T31 (capacity)**. `scripts/hardening/capacity-report.mjs` reports local CPU timings and
  Section 14 formula estimates only. Live Supabase DB sizes (`pg_total_relation_size`), Drive usage
  and target-device 4G p95 timings must be measured during owner-approved pilot testing before
  treating targets as capacity promises.

## 29 December 2026 · Live local stack verification fixes

These runtime compatibility findings came from executing migrations `0001`–`0006` and all 16 Edge
Functions against local Supabase CLI `2.75.0` (Postgres 17, GoTrue `v2.186.0`, PostgREST `14.3`,
Edge Runtime `1.70.0`).

- **GoTrue email provider flag**. `[auth].enable_signup = false` blocks public enrollment while
  `[auth.email].enable_signup = true` keeps email/password login active. Setting the latter to
  `false` causes GoTrue `v2.186.0` to return `422 email_provider_disabled` for all logins.
- **ES256 JWTs vs. legacy gateway**. GoTrue `v2.186.0` signs ES256 tokens rejected by local Edge
  Runtime `v1.70.0`'s symmetric gateway verifier. `scripts/local-worker.mjs` passes
  `--no-verify-jwt` for local serving because every user endpoint independently authenticates via
  `GET /auth/v1/user` and `private.session_valid`. Before production deployment, verify the target
  Supabase project's JWT signing algorithm and gateway behavior.
- **PostgREST 14.3 SQLSTATE handling**. PostgREST retries `40001` (`serialization_failure`) until
  HTTP timeout and returns HTTP `500` for custom `P0xxx` codes. Application conflicts now raise
  `PT409` (immediate HTTP `409 Conflict`), and `handler.ts` evaluates `P0409`/`P0422` before the
  `>= 500` fallback while still mapping genuine `40001` failures to `409`.
- **Separate password rate-limit bucket**. `private.staff_limits` tracks `password_calls` (5/min)
  separately from general operational `calls` (40/min) so an admin password reset immediately after
  active inspections does not lock the user out of `change-password` with `429`.

## 29 December 2026 · Owner decision: Admin-only fleet writes and industrial asset model

Approved by project owner (reference: conversation request `2026-12-29`). Real fleet records, plate
numbers, serial numbers and client documents remain strictly outside Git.

- **Fleet management locked to Administrator (`0007_fleet_assets_and_admin_lock.sql`)**. Only
  `admin` may create, update or cancel sites, vehicles, drivers and assignments. Senior executives
  are read-only on the fleet directory while keeping full submitted inspection visibility, defect
  reviews, reports/CSV, read-only sync summary and reasoned additional-remarks corrections.
- **Multi-type industrial fleet schema**. Added `public.asset_type` (`tipper`, `prime_mover`,
  `trailer`, `truck`, `forklift`, `loader`, `other`), `fleet_code`, `serial_no`,
  `year_of_manufacture`, `identifier_status` (`verified`, `serial_only`, `pending_plate`) and
  nullable `registration` with partial unique indexes and server-derived `category` (`road`,
  `trailer`, `equipment`). `inspections` and `daily_schedule_snapshots` snapshot
  `vehicle_fleet_code_snapshot` alongside the fallback display identifier.
- **Checklist gating preserved**. Only `category = 'road'` assets (`tipper`, `prime_mover`, `truck`)
  are eligible for the provisional road checklist. Trailers and heavy equipment (`forklift`,
  `loader`, `other`) can be registered, viewed and tracked as active or inactive/breakdown now, but
  stay blocked from daily inspections until verified blank checklists are approved and published.
- **Outside-Git bulk importer**. `scripts/fleet/import-assets.mjs` validates RFC 4180 CSVs, rejects
  files inside the Git repository, flags pending plates and duplicates, defaults to dry-run and
  applies idempotently through the audited `fleet-mutate` Edge Function.

## 29 December 2026 · Owner decision: Session persistence and dual Email / Employee ID login

Approved by project owner (reference: conversation request `2026-12-29`).

- **Persist sessions across refresh**. `scripts/local-auth.ts` enables `persistSession: true` with
  storage key `seascape.fleet.auth` (keeping `src/` free of direct browser storage APIs for T30).
  `Pilot.tsx` restores an active session on mount before redirecting so refreshing on any deep route
  keeps the user signed in on that page.
- **Dual Email and Employee ID sign-in (`0008_dual_login_and_session.sql`)**. Added nullable,
  normalized, unique `public.profiles.employee_code` (with explicit column-level `select` grant to
  `authenticated`), `private.login_limits` pre-auth rate limiting (30/min per IP hash, 8/min per
  code), and service-only `public.resolve_employee_login`. Accounts may have an email, an Employee
  ID, or both; email-less accounts receive a non-routable `@auth.seascape.invalid` Auth identity
  managed strictly server-side, and `admin_change_scope` prevents clearing `employee_code` on them.
- **`sign-in` Edge Function**. Unauthenticated gateway (`verify_jwt = false`, total 2 with
  `sync-worker`) performing CORS origin checks, strict schema validation, IP/code rate limiting, and
  uniform `401 INVALID_CREDENTIALS` responses without leaking emails.

## 29 December 2026 · Production Auth client wiring (Phase 7 prep)

Approved by project owner (reference: conversation request `2026-12-29`). No cloud project,
deployment, or secret was created or modified.

- **Bundled Auth SDK**. Installed exact-pinned `@supabase/auth-js@2.90.1` in `package.json` and
  created shared `src/features/auth/client.ts` used by both `dev:pilot` and configured production
  builds (`src/main.tsx`). Removed the Deno pre-bundle step from `dev:pilot` (legacy
  `scripts/local-auth.ts` kept untouched).
- **Fail-closed production config**. Added `productionConfig(url, key)` in
  `src/features/auth/provider.ts` accepting only `https://<project>.supabase.co` base origins with
  `sb_publishable_*` or `anon` JWT keys (rejecting `http:`, loopback, ports, paths, query/hash,
  credentials, subdomains, `service_role`, and `sb_secret_`). Unconfigured builds remain locked on
  `"Sign-in is unavailable"` and exclude demo records.
- **Build-time CSP update**. `public/_headers` stays strictly `connect-src 'self';` in Git.
  `vite.config.ts` exports `applySupabaseCsp` and rewrites `dist/_headers` during production builds
  only when `productionConfig` succeeds, emitting strictly
  `connect-src 'self' https://<project>.supabase.co;`.

## 29 December 2026 · Remote fleet importer mode and redacted client confirmations

No real plate numbers, serial numbers, handwritten identifiers, employee names, signatures or client
form images were added to Git.

- **Remote HTTPS apply mode (`scripts/fleet/import-assets.mjs`)**. Keeps local apply strictly on
  `http://127.0.0.1:54321` by default. Adds `--remote --confirm-host=<project>.supabase.co`
  requiring exact Supabase HTTPS origin, public publishable/anon key, an Administrator session token
  (rejecting `service_role` tokens) and an outside-Git CSV path (`--allow-temp` blocked with
  `--remote`). Reports created vs. replayed site and vehicle counts.
- **Redacted site & fleet clarifications (WhatsApp reference `2026-12-29`)**.
  - Pending Homagama truck plate was supplied outside Git (to be entered in the private CSV only).
  - Homagama confirmed as a new operation/site.
  - Galle tippers and Platizer forklifts confirmed as **two separate sites**.
  - Kurunegala prime movers and trailers confirmed as **one combined site**.
- **Redacted checklist forms received (pending approval before production publication)**.
  - Forklift Daily Check List photo (31 items across 4 sections; Day/Night shifts; Operator +
    Technician columns; actual hour meter and diesel gauge instead of km odometer).
  - Loader/Excavator/Dump truck sheet photo (14 items, `Y / N / N/A`; item #9 unusual noises is
    reverse-polarity where `N` means OK and `Y` means defect).
  - S-Lon Daily Vehicle Check List PDF (27-item road form; Sinhala glyph layer blank in PDF render).
  - Still pending: duplicate Loader row confirmation, Trailer checklist (15 units), confirmation of
    ambiguous Forklift/Road wording and Sinhala labels, employee list, and A02–A18 rules.

## 29 December 2026 · Provisional Forklift and Loader checklists added (`0009`)

Approved for local provisional/demo use only (`demo_only = true`); production publication still
requires Seascape's written sign-off under Section 2. Duplicate uploads (second Loader photo and
duplicate S-Lon road sheet) were deduplicated rather than seeded twice.

- **Separate asset-type binding (`public.asset_type_templates`)**. Preserves `vehicles.category`
  (`road`, `trailer`, `equipment`) while binding `forklift` → `demo-forklift` v1 (31 items) and
  `loader` → `demo-loader` v1 (14 items). Trailers (`15` units) and `other` remain blocked until
  verified blank forms are supplied.
- **Inverted polarity and equipment headers**. Canonical `inspection_responses.answer` stays
  `ok | defect | na` so defect queues, sync and reports remain consistent;
  `checklist_items.invert_polarity` displays `No (N)` as OK and `Yes (Y)` as Defect on Loader item
  #9 (_unusual noises_). Added optional `shift` (`day` / `night`), `meter_hours`, `fuel_level` (0–4)
  and `technician_name` on `inspections`.
