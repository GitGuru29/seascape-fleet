# Seascape Logistics — Fleet Inspection Management System
## Developer-ready implementation specification

**Version:** 1.0 · 29 December 2026 (Asia/Colombo)\
**Audience:** OpenCode, Codex, software developers, project owner\
**Delivery model:** responsive private website, online-only, zero recurring infrastructure cost target\
**Status:** implementation blueprint; not deployed, not an executed SQL migration or a guarantee of free production service.

---

## 0. Coding-agent instructions (read first)

You are implementing a real operational record system for Seascape Logistics (Pvt) Ltd. Treat this document as the project contract. Prioritize correctness, data ownership, confidentiality, maintainability, and small deliverable increments over feature count.

- Read this file and existing repository instructions before changing anything. Inspect the repository; do not discard existing work.
- Implement one phase at a time. At each phase, run formatting, lint, typecheck, tests, and relevant migration/security checks. Report commands and actual outcomes; never claim unexecuted checks passed.
- Use React + TypeScript + Vite for a normal responsive website. No native app, PWA, install prompts, service worker, GPS, AI, offline queue, or paid dependencies.
- Use Supabase PostgreSQL/Auth/Edge Functions and Cloudflare Pages static hosting. Store evidence in company-owned Google Drive; mirror records to Google Sheets. PostgreSQL is authoritative.
- No shared employee login, public registration, public photos, client-side Google tokens, browser service-role key, or direct client writes to business tables.
- Use synthetic demo data only. Never commit real employee names, plate numbers, photos, passwords, tokens, production dumps, or signed URLs. Never copy the handwriting/signatures from client reference images.
- Do not upgrade plans, add billing, use a personal credit card, or change real cloud resources without explicit owner approval. Use local development or mocks until the company grants appropriate access.
- Resolve business questions in section 2 before enabling affected production behavior. Use the labeled provisional defaults for a demo, not silently as company policy.
- Keep a decision log in `docs/DECISIONS.md`. Update `docs/PROGRESS.md` after every phase, with completed requirements, outstanding blockers, SQL/API changes, tests and next task.
- Implement the SQL examples as ordered migrations, adapt to tested Supabase versions, and run a clean reset plus reproducible authorization tests. SQL below is a concrete reference baseline, not a substitute for testing.
- Stop before production launch if any release gate fails. Provide a runnable local demo even if cloud OAuth or client decisions are blocked.

### 0.1 Definition of success

A supervisor on an ordinary phone browser can select an authorized vehicle, enter details, tick each inspection item, attach optional photos, submit once, and obtain a permanent reference. An authorized executive can view that record and history. The same record eventually appears in a private company-owned Google Sheet, with traceable sync status. Neither a Google outage nor a repeated request can cause acknowledged data loss or duplicate inspection records.

## 1. Sources and scope

### 1.1 Confirmed requirements

| ID | Requirement | Source |
|---|---|---|
| C01 | Supervisors inspect and submit daily; drivers are not the primary submitters | WhatsApp conversation and user-supplied voice transcription |
| C02 | Existing process uses paper checklists; records should be centralized | First voice transcription |
| C03 | Tick checklist items and optionally attach photo evidence | First voice transcription |
| C04 | Day-by-day submissions should automatically reach a central Google Sheet or Excel-like register | First voice transcription |
| C05 | Historical records should demonstrate continuity if an incident occurs | First voice transcription |
| C06 | Supervisors sit under junior executives; senior executives oversee operations | WhatsApp conversation |
| C07 | No company budget for recurring service fees | WhatsApp conversation and user's direction |
| C08 | Build a website, not a mobile app or PWA | User's explicit instruction |
| C09 | Dedicated company Google account identified. Address held outside source control. | User. No password requested or retained. |
| C10 | Paper daily vehicle checklist includes bilingual labels, OK / Defect / N/A and remarks | Supplied image(5).webp |
| C11 | Separate loader/excavator/dump-truck check sheet and maintenance remarks exist | Supplied image(6).webp |

The second voice transcription provides availability for clarification, not additional functionality. The audio itself was not independently transcribed for this specification. Reference photographs are used only for checklist structure; personal/vehicle values are intentionally excluded.

### 1.2 Proposed MVP

Required for first production pilot: individual login, role/scope enforcement, basic vehicle/driver/location administration, versioned templates (seed via migration; simple editor can follow), daily reports, photo attachments, reliable submission and revision history, executive inspection list/detail, Google Sheets mirror, audited changes, basic defect follow-up, CSV export, operational recovery and handover.

Recommended after pilot: richer analytics, polished PDF and XLSX exports, configurable template editor, advanced maintenance workflows, bilingual interface toggle, bulk import, configurable notification/approval workflows. Prioritize only if approved; CSV is the initial Excel-compatible export, Google Sheets is mandatory.

### 1.3 Explicit exclusions

Native Android/iOS; PWA; background/offline sync; SMS/email alerts requiring paid services; telemetry/GPS; automated vehicle safety certification; live tracking; AI; separate VPS; paid domain; payroll; inventory; public customer portal; paper signature emulation without approved process.

## 2. Discovery and assumption register

| Decision | Proposed demo default | Confirm before production |
|---|---|---|
| A01 Fleet size, types and sites | One site, synthetic road vehicles | Actual fleet and equipment inventory |
| A02 Inspection schedule | One daily inspection per active assigned vehicle, Sri Lanka local date | Operating days, shifts/trips, holidays, cutoff, exemption process |
| A03 Assignment model | Supervisor directly assigned vehicle; junior assigned site; senior/admin company-wide | Actual reporting/assignment rules and cross-site access |
| A04 Photos | Optional; require a remark for Defect, recommend evidence | Mandatory photos, number and detail, max file size |
| A05 Odometer | Nonnegative integer km, nullable until confirmed; no invented reading | Mandatory km, hours for equipment, exceptions |
| A06 Driver / checker / supervisor sign-off | Capture driver selection, logged-in supervisor attestation, checker optional | Whether signatures, co-sign or approvals still required; no claim digital attestation replaces physical signature |
| A07 Checklist | Road vehicle form v1 seeded below | Confirm every item, Sinhala labels, ambiguous entries and equipment form |
| A08 Defects | Open → Under review → Resolved → Closed; company staff decide vehicle disposition | Escalation, responsibility, critical defect definition, authorization |
| A09 Backdating | Database sets inspection date today; no supervisor backdating | Whether authorized late submission/import allowed |
| A10 Retention | Preserve all submitted records/evidence; no automatic deletion | Retention period, local archives, incident/legal holds, privacy policy |
| A11 Access | Admin creates accounts individually; own history for supervisors; site-scoped executive; company-wide senior | Number of employees, their email availability, enrollment/reset route |
| A12 Language | English UI with verified bilingual item labels; Sinhala-ready font; accept Unicode remarks | Desired Sinhala/English interface and approved translations |
| A13 Connectivity | Stable online browser; clear network errors; no offline promises | Field coverage, available phones/browsers and camera access |
| A14 Central register | One workbook per year created by app, summary and normalized response tabs | Reporting format, which staff may access raw Sheet, retention/export |
| A15 Google owner | Dedicated Gmail as storage owner, only approved administrator authorizes OAuth | Company recovery/2FA custodian, delegated access, available quota |
| A16 Evidence integrity | Store compressed inspection evidence with checksum and audit; preserve original if company requires it | Compression policy and evidence requirements |
| A17 Cancellation/correction | Original immutable; senior appends reasoned correction/revision | Who may correct, void or reopen; approval process |
| A18 Budget | Free plans only; manual backup and owner interventions accepted | Written agreement for capacity, outages, maintenance and possible costs |

**Launch blocker:** company signs off A02, A03, A04, A06, A07, A10, A11, A15, A16, A17, and accepts free-tier risk. Heavy-equipment templates stay disabled pending a legible original. Do not infer unreadable rows.

## 3. Checklist reference / seed

Source image(5).webp shows the title DAILY VEHICLE CHECK LIST, header fields Vehicle No., Date, Driver, KM, per-item OK / Defect / N/A / Remarks, additional remarks and Driver / Checker / Supervisor signature lines. Seed the following 27 observed labels after confirming the exact approved form. English transcription (not newly invented checklist items); labels in parentheses are categories.

| Key | Category | Item |
|---|---|---|
| gen.exterior | General | Exterior |
| gen.interior | General | Interior |
| gen.doors_mirrors | General | Doors & Mirrors |
| gen.wipers | General | Wipers |
| tyre.pressure | Tyres | Air Pressure |
| tyre.condition | Tyres | Condition |
| tyre.spare | Tyres | Spare Tyre |
| eng.oil | Engine | Engine Oil |
| eng.coolant | Engine | Coolant |
| eng.battery | Engine | Battery |
| eng.leakage | Engine | Leakage |
| light.head | Lights | Head Lights |
| light.brake_ind | Lights | Brake & Indicators |
| light.reverse | Lights | Reverse Light |
| light.horn | Lights | Horn |
| safe.brake_steering | Safety | Brake & Steering |
| safe.seatbelt | Safety | Seat Belt |
| safe.extinguisher | Safety | Fire Extinguisher |
| safe.toolkit | Safety | Tool Kit |
| safe.dashcam | Safety | Dash Camera |
| safe.dashcam_chip | Safety | Dash Camera Chip |
| safe.cleaning | Safety | Cleaning Items |
| safe.jack | Safety | Jack |
| safe.grease_jack | Safety | Grease Jack (verify terminology) |
| doc.insurance | Documents | Insurance |
| doc.revenue | Documents | Revenue License |
| doc.emission | Documents | Emission Test |

Some rows appear slash-marked in the example; do not prefill or interpret them as universally N/A. Extra blank row is not a question. The heavy-equipment image contains Y/N/N/A and maintenance remarks; its text is insufficiently legible for an exact implementation. Ask for a clear blank form. Use template-specific answer labels rather than assuming every equipment item maps identically to road vehicle checks.

## 4. Functional requirements

| ID | Feature / rule | Priority |
|---|---|---|
| FR01 | Sign in, sign out, expired-session recovery, no open signup | P0 |
| FR02 | Admin creates and disables individual accounts, assigns role and scope; initial password change enforced | P0 |
| FR03 | Manage vehicles, sites, drivers, active dates and assignments; retain history | P0 |
| FR04 | Select only assigned/eligible vehicle and its published checklist version; display status/date | P0 |
| FR05 | Start/resume server draft; capture header, all required answers, item remarks and additional remarks | P0 |
| FR06 | Mutually exclusive OK/Defect/N/A; never prefill OK; required questions must be answered | P0 |
| FR07 | Attach optional evidence to inspection and/or item; preview, retry, remove only while draft | P0 |
| FR08 | Server validates permissions, answers, attestation and evidence status; submit transaction; unique reference; retry-safe | P0 |
| FR09 | Locked submitted record, immutable historical template and append-only corrections | P0 |
| FR10 | Supervisor sees own history, reference, evidence and sync-independent result | P0 |
| FR11 | Junior sees assigned sites; senior/admin company-wide; date/vehicle/site/supervisor filters | P0 |
| FR12 | Defect generated from each Defect answer; append-only resolution events | P0 |
| FR13 | Track expected vs submitted inspections and uninspected vehicles, based on agreed schedule | P0 |
| FR14 | Automatically mirror inspection/answers/evidence metadata to Google Sheets, retry failures and reconcile | P0 |
| FR15 | Export scoped CSV (formula-safe); print-friendly inspection detail | P0 |
| FR16 | Audit submission, correction, role/scope changes, vehicle/template updates, export and defect changes | P0 |
| FR17 | Admin integration health, queue lag/errors, storage metric snapshot, retry/reconnect instructions | P0 |
| FR18 | Backup and restore procedures with evidence manifest and test | P0 |
| FR19 | Published templates immutable; create next version rather than overwrite | P0 |
| FR20 | Template editor, XLSX/PDF, charts, advanced filters and bilingual UI toggle | P1 |
| FR21 | Bulk import and custom schedule/approval extensions | P2 |

### 4.1 Access matrix

| Operation | Supervisor | Junior | Senior | Admin |
|---|---|---|---|---|
| Draft, upload, submit | Own assigned vehicle | No | No | No by default |
| Read inspections/evidence | Own; no other staff drafts | Submitted at assigned sites | All submitted | All submitted; draft access only support policy |
| Review defects | Read own | Assigned sites | All | All |
| Vehicle/driver read | Assigned vehicles/site directory | Assigned sites | All | All |
| Vehicle and site changes | No | Read | Manage | Manage |
| Employee/scope management | No | No | No | Yes |
| Publish checklist | No | No | No | Yes |
| Correction event | Request via company procedure | No | Authorized | Authorized |
| Export | Own individual print | Site-scoped | All | All |
| Integration/backup administration | No | No | Read summary | Yes |

The UI is not an authorization boundary. RLS protects direct reads. Every mutation is checked by server with resource scope rechecked inside its transaction. Historical inspection site is captured at submission/draft creation, so moving a vehicle does not silently change past inspection visibility. Supervisors can read their own past submissions after reassignment; revoked/disabled accounts see nothing.

## 5. Nonfunctional requirements

- **NFR01 Security:** HTTPS; verified Supabase access token; authorization based on database profile, not user-editable JWT metadata; default deny; no anonymous business data; private evidence; audit.
- **NFR02 Usability:** usable at 320–1440 px widths, no horizontal overflow on inspection workflow; touch targets at least 44 px; keyboard navigation, labeled fields, visible focus, status text plus color, screen reader error summaries.
- **NFR03 Performance:** target initial usable screen within 3 seconds on typical 4G, paginated list API within 2 seconds under ordinary agreed pilot load (measure p95, not SLA); lazy-load photo thumbnails and reports; no full-table queries.
- **NFR04 Reliability:** online-only explicit pending/error states; authoritative transaction before success; retain draft for retry; duplicate-safe writes; durable Sheets outbox. Google integration degradation clearly shown.
- **NFR05 Integrity:** server timestamps UTC, calendar dates via Asia/Colombo; immutable published checklist answers and submitted rows; no silent deletes; archive exports and hash manifest.
- **NFR06 Data privacy:** collect minimal employee data; no background camera access; no public bucket; evidence retrieved using approved role; redact logs; company-approved retention/incident holds.
- **NFR07 Capacity:** alert at 70/85/95% storage/DB thresholds; no auto-upgrade or deletion. Measure real payload and indices before promising capacity.
- **NFR08 Maintainability:** strict TS, schema-generated DB types, feature modules, small functions, lockfile, migration discipline, testable adapters, documented setup.
- **NFR09 Recoverability:** proposed RPO 24 h and RTO next business day with manual/offsite backup; validate with company; not promised until restoration drill succeeds.
- **NFR10 Compatibility:** current Chrome Android/Desktop, Safari iOS/macOS, Edge; support camera file input and normal upload; gracefully reject unsupported media type or convert safely.
- **NFR11 Cost:** free hosting/services subject to quotas, terms, and availability; if capacity exceeded, company chooses archive/upgrade/manual fallback; no surprise charges.

## 6. Architecture and technology

```mermaid
flowchart TD
  S[Supervisor phone browser] --> WEB[React + TypeScript + Vite / Cloudflare Pages]
  E[Executive desktop browser] --> WEB
  WEB --> AUTH[Supabase Auth]
  WEB --> READ[PostgREST read API / RLS]
  WEB --> FN[Supabase Edge Functions]
  READ --> PG[(PostgreSQL)]
  FN --> RPC[Restricted transactional RPC]
  RPC --> PG
  FN --> DRIVE[Private Google Drive API]
  PG --> OUTBOX[Durable sync jobs]
  CRON[Scheduled authenticated worker] --> OUTBOX
  CRON --> SHEETS[Google Sheets API]
  OWNER[Company Google owner] --> OAUTH[One-time OAuth authorization]
  OAUTH --> FN
  OAUTH --> CRON
```

| Layer | Choice |
|---|---|
| Frontend | React, strict TypeScript, Vite, React Router, Tailwind CSS, accessible UI primitives/shadcn |
| Form/data | React Hook Form, Zod, TanStack Query, generated Supabase DB types |
| Backend | Supabase Edge Functions (Deno), PostgreSQL RPC for atomic business writes |
| Database/auth | Supabase PostgreSQL and email/password Auth |
| Evidence | Private Google Drive; compressed JPEG/PNG via browser, backend validates content |
| Sheets | Google Sheets API through same per-file OAuth grant |
| Hosting | Cloudflare Pages static assets, pages.dev default subdomain |
| Tests | Vitest, React Testing Library, pgTAP or SQL integration tests, Playwright |
| Reports | CSV and print CSS first; optional ExcelJS/jsPDF only when accepted |

No Cloudflare Functions required. Requests go directly from authenticated browser to Supabase. Backend service role is narrowly used in Edge Functions; do not rely on RLS when using service role. Authorization checks must be explicit and repeated for state-changing operations. The company owns separate production cloud resources.

## 7. Repository and setup

```text
seascape-fleet/
  README.md
  IMPLEMENTATION_PLAN.md
  .env.example
  .gitignore
  package.json
  package-lock.json
  vite.config.ts
  tsconfig.json
  eslint.config.js
  src/
    app/{router,providers,auth-guard}.tsx
    components/{ui,shared,forms}/
    layouts/{AuthLayout,SupervisorLayout,ExecutiveLayout,AdminLayout}.tsx
    features/
      auth/
      fleet/
      templates/
      inspections/
      evidence/
      defects/
      dashboard/
      reports/
      admin/
    lib/{supabase,query-client,errors,dates,format,csv}.ts
    types/database.generated.ts
    schemas/
    styles/
  public/_headers
  supabase/
    config.toml
    migrations/
      0001_core.sql
      0002_authorization.sql
      0003_inspection_rpc.sql
      0004_seed_templates.sql
      0005_sync_and_audit.sql
    functions/
      _shared/{auth,policy,errors,google,schemas,logging}.ts
      admin-users/index.ts
      fleet-mutate/index.ts
      template-publish/index.ts
      inspection-draft/index.ts
      upload-evidence/index.ts
      evidence-content/index.ts
      submit-inspection/index.ts
      correction/index.ts
      defect-update/index.ts
      sync-worker/index.ts
      integration-health/index.ts
      report-export/index.ts
    seed.sql
    tests/
  scripts/{bootstrap-google,backup,restore,reconcile}/
  tests/{unit,integration,e2e}/
  docs/{DECISIONS,PROGRESS,SECURITY,DEPLOYMENT,OPERATIONS,USER_GUIDE}.md
```

Local setup (pin supported versions in package and CI; choose current Node LTS after checking tool requirements):

```bash
npm create vite@latest seascape-fleet -- --template react-ts
cd seascape-fleet
npm install
npm install @supabase/supabase-js react-router-dom @tanstack/react-query react-hook-form zod
npm install -D supabase vitest @testing-library/react @playwright/test
npx supabase init
npx supabase start
npx supabase db reset
npx supabase gen types typescript --local > src/types/database.generated.ts
npm run dev
```

Docker runs local Supabase only; no Docker deployment. Add npm scripts `lint`, `typecheck`, `test`, `test:e2e`, `build`. Use `npm ci` with committed lockfile. Use local Auth users created through test setup; never seed production credentials.

## 8. Data model and SQL migration reference

Use UUID PKs, timestamptz UTC, stable item codes, explicit foreign keys, normalized answers, date-based assignments and snapshot fields for historical records. Name the public tables as below; keep internal tables and RPC functions non-exposed where practical. On Supabase, business RPC exposed in public schema must have EXECUTE revoked from public/anon/authenticated and granted only service_role. All migrations run in transactions. The examples form a baseline; add tests and constraints for each feature before enabling it.

### 8.1 Migration 0001 — core schema

```sql
create schema if not exists private;
revoke all on schema private from public;
create type public.app_role as enum ('supervisor','junior','senior','admin');
create type public.inspection_state as enum ('draft','submitted');
create type public.answer_value as enum ('ok','defect','na');
create type public.evidence_state as enum ('reserved','ready','failed','removed');
create type public.defect_state as enum ('open','under_review','resolved','closed');
create type public.job_state as enum ('pending','processing','retry','done','dead');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  display_name text not null check (length(display_name) between 1 and 120),
  role public.app_role not null,
  active boolean not null default true,
  must_change_password boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.sites (
  id uuid primary key default gen_random_uuid(),
  name text not null unique, active boolean not null default true
);
create table public.site_memberships (
  profile_id uuid references public.profiles(id) on delete restrict,
  site_id uuid references public.sites(id) on delete restrict,
  primary key (profile_id,site_id)
);
create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  registration text not null,
  category text not null,
  site_id uuid not null references public.sites(id),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (registration = upper(btrim(registration)))
);
create unique index vehicles_reg_uq on public.vehicles(registration);
create table public.drivers (
  id uuid primary key default gen_random_uuid(),
  employee_code text not null unique,
  display_name text not null,
  site_id uuid not null references public.sites(id),
  active boolean not null default true
);
create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id),
  supervisor_id uuid not null references public.profiles(id),
  valid_from date not null,
  valid_until date,
  check (valid_until is null or valid_until >= valid_from)
);
create index assignments_scope_idx on public.assignments(supervisor_id,vehicle_id,valid_from,valid_until);
create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null, version integer not null check(version > 0),
  category text not null, title text not null,
  published_at timestamptz,
  unique(code, version)
);
-- Explicit active template pointer; switching does not modify old versions.
create table public.category_templates (
  category text primary key,
  template_id uuid not null references public.checklist_templates(id)
);
create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.checklist_templates(id),
  item_code text not null, section text not null,
  label_en text not null, label_si text,
  required boolean not null default true,
  allow_na boolean not null default true,
  photo_required_on_defect boolean not null default false,
  sort_order integer not null,
  unique(template_id,item_code), unique(template_id,sort_order),
  unique(template_id,id)
);
create table public.inspections (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id),
  site_id uuid not null references public.sites(id),
  supervisor_id uuid not null references public.profiles(id),
  driver_id uuid references public.drivers(id),
  template_id uuid not null references public.checklist_templates(id),
  inspection_date date not null,
  slot text not null default 'daily',
  state public.inspection_state not null default 'draft',
  mileage_km integer check(mileage_km >= 0),
  additional_remarks text check(length(additional_remarks) <= 4000),
  attested boolean not null default false,
  vehicle_registration_snapshot text not null,
  site_name_snapshot text not null,
  driver_name_snapshot text,
  supervisor_name_snapshot text not null,
  reference text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  draft_version integer not null default 1,
  unique(id,template_id),
  check ((state='draft' and submitted_at is null and reference is null)
      or (state='submitted' and submitted_at is not null and reference is not null and attested))
);
-- One canonical submitted inspection per vehicle/date/slot; drafts may coexist but are reconciled.
create unique index one_inspection_per_slot
  on public.inspections(vehicle_id,inspection_date,slot) where state='submitted';
create index inspections_site_date on public.inspections(site_id,inspection_date desc);
create index inspections_owner_date on public.inspections(supervisor_id,inspection_date desc);
create index inspections_vehicle_date on public.inspections(vehicle_id,inspection_date desc);
create table public.inspection_responses (
  inspection_id uuid not null,
  template_id uuid not null,
  item_id uuid not null,
  answer public.answer_value not null,
  remarks text check(length(remarks) <= 2000),
  primary key(inspection_id,item_id),
  foreign key (inspection_id,template_id) references public.inspections(id,template_id),
  foreign key (template_id,item_id) references public.checklist_items(template_id,id),
  check(answer <> 'defect' or nullif(btrim(remarks),'') is not null)
);
create table public.inspection_photos (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null,
  template_id uuid not null,
  item_id uuid,
  status public.evidence_state not null default 'reserved',
  drive_file_id text unique,
  sha256 text check(sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  mime_type text check(mime_type in ('image/jpeg','image/png')),
  bytes integer check(bytes > 0 and bytes <= 2097152),
  created_at timestamptz not null default now(),
  foreign key (inspection_id,template_id) references public.inspections(id,template_id),
  foreign key (template_id,item_id) references public.checklist_items(template_id,id),
  check (status <> 'ready' or
    (drive_file_id is not null and sha256 is not null and mime_type is not null and bytes is not null))
);
create index photos_inspection_idx on public.inspection_photos(inspection_id);
create table public.defects (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null,
  item_id uuid not null,
  state public.defect_state not null default 'open',
  created_at timestamptz not null default now(),
  unique(inspection_id,item_id),
  foreign key (inspection_id,item_id) references public.inspection_responses(inspection_id,item_id)
);
create table public.defect_events (
  id bigint generated always as identity primary key,
  defect_id uuid not null references public.defects(id),
  actor_id uuid not null references public.profiles(id),
  new_state public.defect_state not null,
  note text not null check(length(btrim(note)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create table public.inspection_corrections (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.inspections(id),
  actor_id uuid not null references public.profiles(id),
  reason text not null check(length(btrim(reason)) between 1 and 2000),
  correction jsonb not null check(jsonb_typeof(correction)='object'),
  created_at timestamptz not null default now()
);
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_created_idx on public.audit_logs(created_at desc);
create table public.sync_jobs (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.inspections(id),
  event_key text not null unique,
  state public.job_state not null default 'pending',
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  lease_token uuid,
  last_error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index sync_due_idx on public.sync_jobs(state,next_attempt_at);
-- Fixed destination row mapping for replay-safe writes. Key = summary/response/evidence/correction entity.
create table private.sheet_rows (
  workbook_period text not null,
  tab text not null,
  entity_key text not null,
  row_no integer not null check(row_no >= 2),
  primary key(workbook_period,tab,entity_key),
  unique(workbook_period,tab,row_no)
);
create table private.sheet_counters (
  workbook_period text not null, tab text not null,
  next_row integer not null default 2,
  primary key(workbook_period,tab)
);
create table private.workbooks (
  workbook_period text primary key,
  spreadsheet_id text not null unique,
  created_at timestamptz not null default now()
);
create table private.request_keys (
  actor_id uuid not null references public.profiles(id),
  operation text not null,
  idempotency_key uuid not null,
  request_hash text not null,
  result jsonb,
  created_at timestamptz not null default now(),
  primary key(actor_id,operation,idempotency_key)
);
create sequence private.inspection_reference_seq;
```

Migration extensions: add explicit eligibility/schedule day table (expected vehicle/date/slot/site, reason/exemption, generated from approved calendar), staff assignment overlap validation, import staging, optional manual late date policy, integration settings and quota snapshots only as approved. Use a persisted daily expected-vehicle snapshot rather than computing old compliance from current active flags. Do not show historical missed checks without a reliable denominator.

### 8.2 Migration 0002 — RLS, grants and read helpers

Read-only client database interface. All writes through functions with service-role-only RPC. Explicitly revoke default table privileges; no insert/update/delete policies for end users. Grant select only to authenticated where necessary; internal IDs/evidence metadata remain behind authorized endpoints. The helpers have fixed search_path and use qualified table names. Run as a trusted database owner (not a client role). Private helper schema must NOT be added to exposed API schemas.

```sql
grant usage on schema private to authenticated,service_role;
grant select,insert,update,delete on all tables in schema private to service_role;
grant usage,select on all sequences in schema private to service_role;
revoke all on all tables in schema private from public,anon,authenticated;
revoke all on all sequences in schema private from public,anon,authenticated;

create function private.colombo_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Colombo')::date;
$$;
create function private.role_of_me() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles
  where id=auth.uid() and active and not must_change_password;
$$;
create function private.can_read_site(p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_of_me() in ('admin','senior'),false)
    or (private.role_of_me()='junior' and exists(
        select 1 from public.site_memberships m where m.profile_id=auth.uid() and m.site_id=p_site));
$$;
create function private.assigned_vehicle(p_vehicle uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.role_of_me()='supervisor' and exists(
    select 1 from public.assignments a join public.vehicles v on v.id=a.vehicle_id
    where a.supervisor_id=auth.uid() and a.vehicle_id=p_vehicle and v.active
      and a.valid_from<=private.colombo_today()
      and (a.valid_until is null or a.valid_until>=private.colombo_today()));
$$;
create function private.can_read_inspection(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.inspections i where i.id=p_id and (
    (private.role_of_me()='supervisor' and i.supervisor_id=auth.uid())
    or (i.state='submitted' and private.can_read_site(i.site_id))));
$$;
create function private.can_read_defect(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.defects d
    where d.id=p_id and private.can_read_inspection(d.inspection_id));
$$;
create function private.can_read_directory_site(p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_read_site(p_site) or
    (private.role_of_me()='supervisor' and exists(
      select 1 from public.vehicles v where v.site_id=p_site and private.assigned_vehicle(v.id)));
$$;
revoke execute on all functions in schema private from public,anon,authenticated;
grant execute on function private.colombo_today(),
 private.role_of_me(),private.can_read_site(uuid),private.assigned_vehicle(uuid),
 private.can_read_inspection(uuid),private.can_read_defect(uuid),
 private.can_read_directory_site(uuid) to authenticated;
grant execute on function private.colombo_today() to service_role;

do $$
declare t text;
begin
  foreach t in array array['profiles','sites','site_memberships','vehicles','drivers','assignments',
    'checklist_templates','category_templates','checklist_items','inspections',
    'inspection_responses','inspection_photos','defects','defect_events',
    'inspection_corrections','audit_logs','sync_jobs']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
  end loop;
end $$;

grant select on public.profiles,public.sites,public.site_memberships,public.vehicles,
 public.drivers,public.assignments,public.checklist_templates,public.category_templates,
 public.checklist_items,public.inspections,public.inspection_responses,
 public.defects,public.defect_events,public.inspection_corrections to authenticated;
-- Not granted: inspection_photos, sync_jobs, audit_logs. Use scoped Edge endpoints returning sanitized DTOs.
create policy profile_read on public.profiles for select to authenticated
 using (id=auth.uid() or private.role_of_me()='admin');
-- Self profile may remain readable while password-change-required; no operational data.
create policy site_read on public.sites for select to authenticated
 using (private.can_read_directory_site(id));
create policy membership_read on public.site_memberships for select to authenticated
 using (private.role_of_me()='admin' or (private.role_of_me() is not null and profile_id=auth.uid()));
create policy vehicle_read on public.vehicles for select to authenticated
 using (private.can_read_site(site_id) or private.assigned_vehicle(id));
create policy driver_read on public.drivers for select to authenticated
 using (private.can_read_directory_site(site_id));
create policy assignment_read on public.assignments for select to authenticated
 using (private.role_of_me() in ('admin','senior')
    or (private.role_of_me()='supervisor' and supervisor_id=auth.uid())
    or exists(select 1 from public.vehicles v where v.id=vehicle_id and private.can_read_site(v.site_id)));
create policy template_read on public.checklist_templates for select to authenticated
 using (private.role_of_me()='admin' or (private.role_of_me() is not null and published_at is not null));
create policy category_template_read on public.category_templates for select to authenticated
 using (private.role_of_me() is not null);
create policy item_read on public.checklist_items for select to authenticated
 using (exists(select 1 from public.checklist_templates t where t.id=template_id));
create policy inspection_read on public.inspections for select to authenticated
 using (private.can_read_inspection(id));
create policy response_read on public.inspection_responses for select to authenticated
 using (private.can_read_inspection(inspection_id));
create policy defect_read on public.defects for select to authenticated
 using (private.can_read_inspection(inspection_id));
create policy defect_event_read on public.defect_events for select to authenticated
 using (private.can_read_defect(defect_id));
create policy correction_read on public.inspection_corrections for select to authenticated
 using (private.can_read_inspection(inspection_id));
```

Do not expose writable SQL views or SECURITY DEFINER functions inadvertently. Any reporting view must use security_invoker or return scoped results via Edge Function. Add explicit permission checks to every new table/function. Test direct REST calls rather than only UI. Admin is an application role, not Supabase database/service-role access.

### 8.3 Migration 0003 — immutable records and transactional submission

Add triggers preventing update/delete on submitted inspections, changes to responses or evidence metadata whose inspection is submitted, changes to published templates/items, and updates/deletes of audit/defect/correction events. For child mutation, lock parent inspection row with FOR UPDATE before checking state (both OLD and NEW parents if reparenting; preferably prohibit reparent entirely). Publish template only after validating content; switching category pointer requires matching published template/category. Audit triggers are defense in depth, not protection against infrastructure owners.

```sql
create function private.protect_submitted() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.state='submitted' then
    raise exception 'submitted inspection is immutable' using errcode='23514';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger protect_submitted before update or delete on public.inspections
for each row execute function private.protect_submitted();

create function private.protect_inspection_child() returns trigger
language plpgsql set search_path = '' as $$
declare p uuid; s public.inspection_state;
begin
  if tg_op='UPDATE' and old.inspection_id<>new.inspection_id then
    raise exception 'cannot reparent inspection child';
  end if;
  if tg_op='INSERT' then p:=new.inspection_id; else p:=old.inspection_id; end if;
  select state into s from public.inspections where id=p for update;
  if s is distinct from 'draft' then raise exception 'inspection child is locked'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger protect_answers before insert or update or delete on public.inspection_responses
for each row execute function private.protect_inspection_child();
create trigger protect_photos before insert or update or delete on public.inspection_photos
for each row execute function private.protect_inspection_child();

create function public.finalize_inspection(p_actor uuid,p_id uuid,p_version integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.inspections%rowtype; actor public.profiles%rowtype; ref text; stamp timestamptz;
begin
  -- Actor is supplied ONLY by server after JWT validation, never from client body.
  select * into actor from public.profiles where id=p_actor for share;
  if not found or not actor.active or actor.must_change_password or actor.role<>'supervisor' then
    raise exception 'forbidden' using errcode='42501';
  end if;
  select * into i from public.inspections where id=p_id for update;
  if not found or i.supervisor_id<>p_actor then
    raise exception 'not found' using errcode='P0002';
  end if;
  if i.state='submitted' then
    return jsonb_build_object('id',i.id,'reference',i.reference,'submittedAt',i.submitted_at);
  end if;
  if i.draft_version<>p_version then raise exception 'draft version conflict' using errcode='40001'; end if;
  if i.inspection_date<>private.colombo_today() then raise exception 'inspection date expired'; end if;
  perform 1 from public.vehicles v
    join public.assignments a on a.vehicle_id=v.id
    where v.id=i.vehicle_id and v.active and v.site_id=i.site_id and a.supervisor_id=p_actor
      and a.valid_from<=i.inspection_date and (a.valid_until is null or a.valid_until>=i.inspection_date)
    for share of v,a;
  if not found then raise exception 'vehicle not assigned' using errcode='42501'; end if;
  if not i.attested then raise exception 'attestation required'; end if;
  if i.driver_id is not null and not exists(select 1 from public.drivers d
       where d.id=i.driver_id and d.site_id=i.site_id and d.active) then
    raise exception 'invalid driver';
  end if;
  if not exists(select 1 from public.checklist_templates t join public.vehicles v on v.id=i.vehicle_id
     where t.id=i.template_id and t.published_at is not null and t.category=v.category) then
    raise exception 'invalid template';
  end if;
  if exists(select 1 from public.checklist_items k
    left join public.inspection_responses r on r.inspection_id=i.id and r.item_id=k.id
    where k.template_id=i.template_id and
      ((k.required and r.item_id is null) or (not k.allow_na and r.answer='na'))) then
    raise exception 'missing or invalid checklist answers';
  end if;
  if exists(select 1 from public.inspection_photos p where p.inspection_id=i.id
      and p.status in ('reserved','failed')) then raise exception 'evidence incomplete'; end if;
  if exists(select 1 from public.checklist_items k
    join public.inspection_responses r on r.item_id=k.id and r.inspection_id=i.id
    where k.template_id=i.template_id and k.photo_required_on_defect and r.answer='defect'
    and not exists(select 1 from public.inspection_photos p
       where p.inspection_id=i.id and p.item_id=k.id and p.status='ready')) then
    raise exception 'required defect evidence missing';
  end if;
  stamp:=clock_timestamp();
  ref:='INS-'||to_char(i.inspection_date,'YYYYMMDD')||'-'||nextval('private.inspection_reference_seq'::regclass)::text;
  update public.inspections set state='submitted',submitted_at=stamp,reference=ref,updated_at=stamp
    where id=i.id;
  insert into public.defects(inspection_id,item_id)
    select inspection_id,item_id from public.inspection_responses
    where inspection_id=i.id and answer='defect';
  insert into public.audit_logs(actor_id,action,entity_type,entity_id)
    values(p_actor,'inspection.submit','inspection',i.id);
  insert into public.sync_jobs(inspection_id,event_key)
    values(i.id,'inspection:'||i.id::text);
  return jsonb_build_object('id',i.id,'reference',ref,'submittedAt',stamp);
end $$;
revoke all on function public.finalize_inspection(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.finalize_inspection(uuid,uuid,integer) to service_role;
```

This function assumes locked, validated server drafts; implement draft create/update RPC separately with actor/scope checks, template selection, site snapshot, optimistic version and response writes in one transaction. Map unique partial-index violation 23505 to 409 ALREADY_INSPECTED; display existing authorized result if permitted, otherwise generic status. A response lost after commit can be safely retried with same draft ID. A second draft for same vehicle/slot cannot submit. Never perform Google calls in the transaction.

### 8.4 Additional migration contracts (implement and test)

- `create_draft(actor, vehicle, clientDraftId)`: lock actor/vehicle/assignment, derive local date and site, resolve published template pointer from category; set snapshots, initial draft_version; validate driver and return existing same clientDraftId on replay. Restrict draft creation/saving to eligible active assignment.
- `save_draft(actor,id,expectedVersion,header,answers)`: lock draft; same authorization; validate all input and limits; insert/update/delete answers transactionally; increment draft_version; return 409 on mismatch. Preserve only current intended answers; reject unknown item codes.
- `reserve_photo(actor,draftId,itemId,photoId,metadata)`: lock draft; validate ownership, assignment, item, per-photo and per-draft limits; create reservation including expected byte hash; avoid duplicate ID; reuse existing reservation only if payload matches.
- `complete_photo(actor,photoId,driveId,hash,size,mime)`: lock parent draft; verify exact reservation and persisted Drive ID; set ready; audit. Deletion/removal only draft, mark removed then queue orphan cleanup. Finalize rejects unfinished reservations; removed ones do not block.
- `review_defect(actor,id,newState,note)`: require authorized executive site; lock defect; validate transition, append event and update state in one transaction; audit and enqueue sync event. Supervisors never edit defects.
- `append_correction(actor,id,reason,correction)`: senior/admin only, submitted record; validate allowed fields, preserve original, add audit and unique outbox event. No correction-overwrite. If void/replacement approved, design separate lifecycle and exclusion semantics before implementation.
- `admin_change_scope`, `fleet_mutate`, `publish_template`: lock resources, recheck active role, validate referential scope and role constraints, append audit. Reject disabling last active admin. Create a complete immutable version first and atomically switch pointer.
- Auth account creation is cross-system: use Auth Admin API with verified company-assigned email and temporary strong secret, then create profile. If profile creation fails, roll back/disable Auth user and record remediation. No email invitation dependency by default.
- `claim_sync_jobs(workerId,limit)`: service only; use SELECT ... FOR UPDATE SKIP LOCKED, leases and lease_token, increment attempts atomically, reclaim expired leases, cap attempts and batch size. Complete/fail only if lease token still matches.
- `allocate_sheet_row(period,tab,key)`: service only; transaction locks counter row; return existing mapping or allocate unique row once. Store mapping before external write.
- Create append-only triggers for audit and event tables and published template/child protection; test both INSERT/UPDATE/DELETE paths and publish race. Store no secrets in audit.
- Add explicit grants for every RPC; revoke PUBLIC/anon/authenticated EXECUTE on all newly created functions by default; restrict custom schemas and service RPCs. Use no permissive write RLS.
- Seed 27 item rows from section 3 with stable codes/order; labels_si nullable until verified; set rules from approved requirements; publish only approved version. Demo template flagged as nonproduction.

## 9. API contract

Base: `{SUPABASE_URL}/functions/v1/{function}`. Client sends Authorization Bearer Supabase access token; never passes actor ID/role as trusted input. Edge verifies token through Auth getUser or verified JWT mechanism; then fetch active profile and check scope. Reject missing/expired identity (401), disabled/unauthorized (403), invalid payload (422), conflict (409), rate limit (429), integration unavailable (503). Use generated DB read API only where RLS allows. CORS explicit prod/dev origins; return safe errors, not SQL/provider details.

Standard error:
```json
{"error":{"code":"DRAFT_CONFLICT","message":"Draft changed. Refresh and try again.","requestId":"uuid","fieldErrors":{"responses":"Answer required"}}}
```

| Endpoint | Method | Request | Success | Auth |
|---|---|---|---|---|
| change-password | POST | temporaryPassword, newPassword (never logged) | mustChangePassword=false | authenticated own pending profile |
| admin-users | POST | action:create/disable/reset/change-role, email, displayName, role, scope (action-specific) | userId/status | admin |
| fleet-mutate | POST | entity/action/data/version | entityId/version | senior/admin |
| template-publish | POST | category, code, title, items, basedOnVersion | templateId/version | admin |
| inspection-draft | POST | action:create, vehicleId, clientDraftId | draft with template/revision | supervisor assigned |
| inspection-draft | PATCH | id, expectedVersion, header, answers | draftVersion | owner assigned |
| upload-evidence | POST multipart | draftId, itemId?, photoId, file | photoId/status/hash | owner assigned |
| upload-evidence | DELETE | draftId, photoId | removed | owner draft |
| evidence-content | GET | inspectionId, photoId or list=true | safe metadata or image bytes | authorized inspection reader |
| submit-inspection | POST | draftId, expectedVersion | id/reference/submittedAt | owner assigned |
| defect-update | POST | defectId, newState, note, idempotencyKey | state/eventId | scoped executive |
| correction | POST | inspectionId, reason, correction, idempotencyKey | correctionId | senior/admin |
| report-export | POST | dateFrom/dateTo/site/vehicle/status | scoped CSV file | authorized executive |
| integration-health | GET | none | queue/storage/lastSync, safe error summaries | senior/admin |
| sync-worker | POST | internal worker credential, optional bounded job selection | counts | scheduled worker only |

Examples:

```json
{"action":"create","vehicleId":"uuid","clientDraftId":"uuid"}
```
```json
{"id":"uuid","expectedVersion":1,"header":{"driverId":"uuid","mileageKm":123456,"additionalRemarks":"","attested":true},"answers":[{"itemId":"uuid","answer":"ok","remarks":""},{"itemId":"uuid","answer":"defect","remarks":"Visible damage; photo attached."}]}
```
```json
{"draftId":"uuid","expectedVersion":2}
```
```json
{"id":"uuid","reference":"INS-20261229-123","submittedAt":"2026-12-29T04:30:00Z","syncStatus":"pending"}
```

Payload limits: reject unknown keys, Zod UUID/enums, trimmed strings, max remark/array sizes; no arbitrary storage paths, remote URLs, SQL filters or caller-supplied spreadsheet IDs. Idempotency keys on cross-request operations; record request hash and saved result, return 409 for incompatible reuse. The upload photoId is an idempotency identifier; finalize is keyed by draftId. Server-generated snapshots, date, reference, role and sync state not accepted from browser. Paginate lists (default 25, max 100) with stable ordering by date and ID; cap export date span and stream/batch large exports. Avoid unbounded joins.

## 10. Authentication and company ownership

### 10.1 Accounts

- Company owns Google, Google Cloud, Supabase, Cloudflare and private repository/invites. Engineer uses delegated access; company maintains recovery and 2FA. Do not share company Gmail as application login for everybody.
- Disable public sign-up; only Auth Admin API from trusted Edge Function. Provision verified employee emails with company-approved identity verification; no fabricated worker mailboxes.
- Supabase default email delivery is restricted to project team recipients and currently limited to 2 messages/hour; therefore **do not build mandatory automated password-reset/invitation mail into zero-cost MVP**. Use admin-assisted identity-verified reset/provisioning through Auth Admin API and one-time code/temporary password conveyed through company-approved secure channel. Never log or store plaintext.
- Enforce must_change_password before operational reads/mutations. Implement password change via authenticated user password update and server verification flow: dedicated server endpoint verifies current temporary credential and user identity, calls Auth password update, then clears profile flag after success; reject unauthorized self-clearing. Do not persist credentials. Design failed partial update recovery; if profile update fails, admin reset again. Consider approved SMTP if company wants self-service later.
- Admin disable: set profile active=false first (immediate RLS denial), revoke sessions/ban user, audit; never delete historical profile. Restrict role/scope changes to admin. Prevent last-admin lockout.
- Use Auth provider SDK for session refresh. Configure redirect allowlist only localhost/dev and deployed HTTPS. Handle token expiration and logout; clear React Query cache and local form memory on logout. No operational records cached persistently on shared phones. CSP and dependency hygiene mitigate XSS.

### 10.2 Environment

Frontend .env.example (public configuration only):

```dotenv
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
VITE_APP_NAME=Seascape Fleet Management
```

Backend secrets (Supabase secret manager; values provisioned by owner, no committed .env):
```dotenv
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REFRESH_TOKEN=
GOOGLE_DRIVE_ROOT_FOLDER_ID=
GOOGLE_OWNER_EMAIL=
SYNC_WORKER_SECRET=
ALLOWED_ORIGINS=
```

Use platform-provided Supabase server service key only in Edge Functions. Never include it in VITE variables. Set secret access narrowly; redact tokens from logs, error tracking, build output and CI. Rotate after personnel changes or compromise. No Gmail account password is needed by the website.

## 11. Google Drive and Sheets integration

### 11.1 Authorization setup (owner performs consent)

1. Owner signs in to the dedicated account; enable company-controlled recovery and 2FA. Create company-owned Google Cloud project `seascape-fleet-management`; enable Drive API and Sheets API. Do not enable paid Google Cloud products or billing automatically.
2. Configure Google Auth Platform OAuth consent branding, support contact and external audience appropriate for consumer Gmail; add authorized owner for testing. Consumer Gmail cannot use Workspace-only internal audience/domain-wide delegation.
3. Create OAuth client for an authorized bootstrap tool. Preferred: Desktop OAuth client + local loopback redirect and PKCE for one-time owner consent; alternatively web client with exact HTTPS callback and server-side state/PKCE. Use documented authorization-code flow, access_type=offline, prompt=consent if refresh token needed. Owner completes browser consent; no password scraping or automated login.
4. Request only `https://www.googleapis.com/auth/drive.file` for app-created Drive folders/files and spreadsheets. Both APIs support it; do not request full Drive or all-spreadsheets scopes. Create the folders and workbook with same OAuth application; arbitrary pre-existing files are not automatically accessible through this limited scope. If migrating existing files, use approved Picker flow or copy/create via app.
5. Verify grant belongs to designated owner during bootstrap (owner checks Drive identity and app-origin resources; request minimal identity scope only if needed). Exchange code server-side; write refresh token to protected secret store, then discard local token output/temp files. Access tokens cached server-side only for their lifetime; refresh once on 401; if invalid_grant, mark disconnected and require reauthorization.
6. **Testing-mode trap:** external consent screen in Testing commonly issues refresh tokens expiring after 7 days for Drive scopes. Move to suitable production publishing configuration, satisfy applicable Google branding/verification/user-data obligations, confirm owner grant persists and test reconnect. Non-sensitive drive.file reduces verification scope but does not guarantee instant approval. Do not bypass consent or warnings.
7. Consumer Gmail Drive file ownership requires the user's delegated OAuth; do not assume a service account can upload files using the Gmail user's personal quota. No shared drive or paid Workspace assumed.
8. Create and verify app-owned root folder plus yearly workbook, record IDs, check storage and restricted sharing. Use mock adapter for local CI and a separate dedicated test account/project if possible.
9. Keep production owner and OAuth credentials stable; if client changes, test access to already-created files before cutover. Rotate/revoke intentionally; preserve records and documented reconnect.

### 11.2 Evidence storage

Directory scheme (store actual file/folder IDs, not path as authorization):

```text
Seascape Fleet Management/
  Evidence/
    2026/12/<vehicle-id>/<inspection-id>/<photo-id>.jpg
  Registers/
    Seascape Inspection Register 2026
  Backups/
    2026-12-29/
  Documentation/
```

- File input accepts images, optional capture=environment; also allow existing file selection. Preview full-size image, compress to ~150–350 KB target if legible, max accepted 2 MiB per compressed photo, JPEG/PNG only, proposed max 5 per inspection. Do not compress away necessary detail. Preserve original separately if approved; document capture/original meaning. Remove unnecessary metadata; never collect GPS by default.
- Browser computes optional checksum for retry metadata; backend independently checks magic bytes/decodability, size, type, hashes stored bytes using SHA-256. Reject SVG/HTML/executable content. Avoid reading huge body into memory; enforce request limits. Treat image uploads as untrusted.
- Generate/record a Drive file ID using Drive generateIds API for JPEG/PNG uploads before sending bytes; persist that ID with reservation. Use multipart upload to deterministic file ID with appProperties photo_id, inspection_id. If retry gets already-exists or lost response, fetch by stored ID and verify hash/size (download/hash if necessary) before marking ready. Reservation RPC must store only first generated ID under lock; unused IDs are harmless. Avoid parallel overwrite with lease/reservation.
- Sequence: reserve → upload bytes → verify → complete database row. External calls cannot share DB transaction; recover lost response, reconcile reservations, identify orphaned files via appProperties. Never treat unverified upload as ready. Remove draft photo by state transition then asynchronous cleanup with checks; never remove submitted evidence automatically.
- If Drive down: allow draft save, clearly mark photo upload failed, offer retry or explicitly remove optional attachment before submission. Required photo drafts remain blocked. No fabricated evidence, no silent drop. If no photos needed and policy permits, inspection can submit when Drive unavailable.
- Private photos: browser requests evidence-content with inspectionId/photoId; backend checks current authorization and relationship, downloads Drive bytes, returns verified image content type, Cache-Control: private, no-store, X-Content-Type-Options: nosniff. Use authenticated fetch → object URL in UI, revoke URL on unmount. Never expose bearer tokens or publicly shared Drive links.
- Company owner can access underlying files outside app; technical audit controls do not make storage tamper-proof against owners. Review permissions, hash verification, backup manifest, incident hold.

### 11.3 Sheets workbook schema

Start with one workbook per year (period key YYYY); if capacity requires, use approved quarterly/monthly periods (YYYY-Qn or YYYY-MM), with a deterministic period key persisted for each record and replay. Do not remap an already-synced record without reconciliation. All tabs generated by app. Restrict direct edit to company custodians (prefer viewers); use separate human analysis tabs/files, not sorting/deleting machine-managed rows. No raw credentials, public evidence URLs, or sensitive unrelated details.

| Tab | Columns |
|---|---|
| Inspections | inspection_id, reference, local_date, submitted_utc, vehicle_id, registration_snapshot, site_snapshot, supervisor_id/name, driver_snapshot, mileage_km, template_code/version, result, defect_count, additional_remarks, attested |
| Checklist Responses | response_key, inspection_id, reference, item_code, section, label_snapshot, answer, remarks |
| Evidence | photo_id, inspection_id, reference, item_code, mime, bytes, sha256, private file reference (owner-only if approved) |
| Defect Events | event_key, defect_id, inspection_id, item_code, state, actor_ref, note, utc_time |
| Corrections | correction_id, inspection_id, reason, summary, actor_ref, utc_time |
| Monthly Summary | Optional calculated reports; never machine-sync destination for authoritative records |

Spreadsheet writes use RAW input option so malicious user-entered strings cannot become formulas; CSV export separately escapes leading formula characters. Include unique IDs in every machine row. Sheet is mirror, not primary source; sheet edits never flow back into DB.

### 11.4 Reliable outbox and replay

- Insert sync job in same DB transaction as submission/correction/defect event. Worker processes committed data. UI shows submitted with pending sheet sync; not failed merely due to Google Sheets.
- Use persisted row allocation per workbook/tab/entity key. Batch fixed-range writes, not blind `append`; retry writes identical row with same key. For workbook creation, preprovision annual workbook through admin/bootstrap and verify stored ID; if missing, mark setup needed rather than create uncontrolled duplicates. Progressively grow grid in bounded batches when row reaches capacity.
- If a prior response was uncertain, check key at mapped row. Empty row or same key is safe to write; mismatched key means drift, stop/reconcile. Do not sort machine-managed tabs; a concurrent owner edit can still race (owner restrictions and daily reconciliation mitigate).
- Scheduled Supabase Cron/pg_cron + pg_net or approved free scheduler invokes sync-worker every 5–15 min using Vault-stored worker secret and correct gateway config. Confirm Cron availability/quota on actual Free project; use admin-only retry button as fallback but automatic sync is a release requirement. No public unauthenticated worker. Worker validates secret constant-time, bounded processing, no arbitrary job injection. If JWT gateway disabled for internal endpoint, independently authenticate every request.
- Worker claims batch with lease, allocates rows, writes Google API batch, updates job state only with lease token. Retry transient 429/5xx/network with exponential backoff and jitter; honor Retry-After; plan max 8 attempts, cap to hours; permanent permission/invalid request fails visibly, owner reconnect/remediate and requeue. Expired processing lease recoverable.
- Record safe error codes, job attempt count, last success, pending age. Never log Google raw headers/body containing personal data. Compare DB and spreadsheet keys/counts daily (scheduled or assigned operator) and repair using mapping; audit mismatches. On missing/corrupt workbook, create new authorized register, rebuild from DB under explicit admin procedure.
- Limit request rate well below Google user quotas; batch by tab/year; use serialized per-workbook writes or stable nonoverlapping rows and coordinated grid resize; avoid overlapping worker leases. Mark done only after all required rows written. Duplicate external requests must be harmless.

## 12. Responsive website UI/UX

Use professional logistics identity, not a native-app experience. Navy #0f172a, blue #0369a1, background #f8fafc, success #15803d, warning #a16207, danger #b91c1c, accessible contrast. Inter/system plus Noto Sans Sinhala fallback. Company logo only if provided/authorized. No decorative filler.

| Route | Audience | Screen / acceptance |
|---|---|---|
| /login | Everyone | Email/password, show password, human-readable failure, no registration |
| /change-password | Provisioned accounts | Required initial password change, error/recovery |
| /supervisor | Supervisor | Today's assigned vehicles, completion badge, Continue/New inspection, history |
| /supervisor/inspections/new | Supervisor | Select vehicle and confirm date/template, create draft |
| /supervisor/inspections/:id | Supervisor | Header, sections, status buttons, item remarks/photos, progress, save/submit |
| /supervisor/history | Supervisor | Date/vehicle filter, status, receipt, print |
| /executive | Junior/Senior | Today's expected/completed/missing, defects, pending sync indicator; filters |
| /executive/inspections | Executive | Paginated responsive table/cards, date/site/person/vehicle/status, CSV |
| /executive/inspections/:id | Executive | Read-only historical snapshot, verified items, evidence, corrections |
| /executive/vehicles | Executive | Vehicle list/history, operational status, scoped access |
| /executive/defects | Executive | Open defect list, severity if approved, authorized resolution history |
| /executive/reports | Executive | Date range/site report, count denominators, CSV/print |
| /admin/users | Admin | Provision, role/site assignment, disable/reset; confirm destructive actions |
| /admin/fleet | Admin | Vehicle, driver, site, effective assignment management |
| /admin/templates | Admin | V1 list/version/publish; editor P1 or admin migration MVP |
| /admin/integrations | Admin | Drive/Sheet health, queue errors/retry, quota snapshot, reconnect steps |
| /admin/audit | Admin | Filtered read-only activity; sanitized metadata |

Mobile inspection screen wireframe:

```text
Daily inspection                       [Save]
Vehicle: <assigned registration>
Date: <local date>    Driver: [Select]
KM: [       ] (if required)
Progress  8 / 27
General
Exterior
[ OK ] [ Defect ] [ N/A ]   (none selected initially)
Remarks [optional]
[Add photo]
...
[Previous section] [Next section]
Additional remarks [...]
[ ] I confirm I performed this inspection.
[Review and submit]
```

- Sections expandable, sticky bottom next/save buttons without covering fields. Defect choice reveals required remark and optional/required photo per rule. Provide error summary linked to section; do not reset completed answers on failed request.
- Save on explicit action or debounced online save with visible saved/error time; optimistic version conflict prompts reload. Keep unsaved edits in memory and warn on navigation; no offline storage/PWA. Do not show saved until server acknowledges.
- Review screen lists missing answers, pending uploads, defects, attestation. Disable submit while request pending; allow retry same draft after timeout. On success display reference and submitted timestamp, return to dashboard.
- On desktop use sidebar and main content with search/filter/table; on mobile sidebar collapses, table uses cards or deliberate scroll within table, not whole page.
- Handle loading, empty/no assigned vehicles, 401/403, network loss, stale draft, Google degraded, no evidence, image fail and missing schedule data. Distinguish "submitted" from "all checks OK"; never label vehicle safe solely from checklist.
- Dashboard daily denominator comes from expected schedule snapshots; show count and date, not invented compliance. If schedule unavailable, show submissions only and "schedule not configured."

## 13. Security design and threat checks

| Threat | Mandatory control |
|---|---|
| Broken access control / IDOR | RLS and server checks on every operation, including evidence/report, current active role and site |
| Authorization bypass via HTTP | Reject direct business writes; service role endpoints validate user and resource, never trust role/body |
| Account abuse | Closed registration, strong individual credentials, admin reset, lockout/rate limits, session revocation |
| Credential leak | Secret manager, no OAuth/service keys in browser, redacted logs, git secret scan |
| Malicious file | Size cap, content validation/decoder, plain JPEG/PNG, no remote URLs, no public links |
| Tampered record | Auth-stamped server time, locked original rows, audit/corrections, snapshot labels, checksum manifest |
| Duplicate writes | Unique date/slot, idempotency keys and locked rows, fixed Sheet row map |
| Formula injection | Google RAW values; CSV escape leading = + - @ tab CR (including after leading whitespace), quote fields correctly |
| XSS/CSRF | React escaped text, no raw HTML for remarks, CSP, explicit origins, auth bearer not ambient cookie, OAuth state/PKCE |
| Denial of service | Pagination, upload size/count/rate, bounded jobs, batch quotas, no uncontrolled retries |
| Data loss | Tested backups, file manifest, no destructive deletion; recovery ownership |
| Privacy | Need-to-know data, no analytics tracker or GPS by default; company-approved evidence/retention |

Cloudflare `public/_headers` set X-Content-Type-Options: nosniff, Referrer-Policy: no-referrer, frame-ancestors 'none', appropriate Permissions-Policy (camera only if needed), restrictive CSP with explicit Supabase HTTPS origin, image-src self/blob/data as needed, script-src self. Avoid unsafe-inline where possible; test bundled styles/SDK. No sensitive cache in CDN. Security review must check real production headers, CORS preflight and OAuth redirect.

## 14. Free-tier constraints and cost validation

**Official provider pages checked 29 December 2026.** Limits are subject to change, account-specific settings and terms. This is an engineering target, not a promise of uninterrupted or permanent zero-cost availability. Company must verify its dashboard and terms before launch; do not attach billing or switch plans automatically.

| Provider | Verified published limit | Design impact |
|---|---|---|
| Supabase Free | $0; 500 MB DB; 50,000 MAU; 1 GB object storage; 5 GB egress + 5 GB cached egress; 2 active projects; inactivity pause after 1 week | Photos on Drive; compact rows/indices, paginated reports, monitor evidence proxy egress; operator resumes paused instance. Free plan not a production SLA. |
| Supabase Edge Functions | 500,000 invocations per free quota period | Bounded worker and photo requests, monitor actual billing/usage dashboard. |
| Supabase Auth default email | Project-team recipients only, currently 2 emails/hour | Admin-assisted provisioning/reset; custom SMTP only if approved. |
| Cloudflare Pages static | Free unlimited static requests; 500 builds/month, one concurrent build; free site max 20,000 files; individual static asset max 25 MiB | Static SPA only; no paid domain or Workers dependency; check build quota in dashboard. |
| Google personal account | Up to 15 GB shared across Drive/Gmail/Photos | Actual free space may be lower; photos and backups share quota; company archives or pays if exhausted. |
| Sheets API | 300 reads/min/project, 60 reads/min/user/project; same write quotas; recommended request payload <=2 MB | Batch and backoff; no blind append; monitor register size. |
| Drive API | Standard Tier has no charge; 1,000,000 quota units/min/project and 325,000/min/user/project; new billing rollout on April 1, 2027 for Scaled Tier | Stay on Standard Tier; do not enroll in Scaled Tier; monitor quota and throttling. REST API is used, not MCP. |
| Google Sheets file cap | Google currently publishes up to 20 million cells or 100 MB per spreadsheet | Split registers into deterministic monthly/quarterly workbooks if approaching capacity. |
| Google OAuth | External Testing refresh token commonly expires after 7 days for requested scopes; drive.file recommended non-sensitive scope | Production publishing/verification and reconnect runbook. |
| GitHub private source repo | Select company-owned free private repository if available; verify organization features/CI allowance | Local checks as default; no paid CI runners. |

Further setup gates: check Drive API current per-project/user usage, file limits, auth rate limits, Edge runtime/request size/time quotas, Cron/pg_net availability and limits for selected Supabase region/project, Cloudflare build/deployment and acceptable-use terms. Verify any company business-use terms/account eligibility; do not infer commercial permission from pricing alone. No paid Workspace or SMTP is assumed. No need for billing-enabled Google Cloud Storage in this design.

### Capacity scenarios (decimal GB, photos only)

| Fleet/day | Photos/inspection | Avg bytes | 30 days | 365 days |
|---:|---:|---:|---:|---:|
| 30 | 1 | 150 KB | 0.135 GB | 1.64 GB |
| 50 | 2 | 200 KB | 0.60 GB | 7.30 GB |
| 100 | 3 | 250 KB | 2.25 GB | 27.38 GB |

Formula = vehicles × photos × compressed bytes × days. Separate photo viewing egress from storage: 50 users viewing 20 x 200 KB images per day ≈ 6 GB/month, already material against Supabase egress. Lazy load, avoid unnecessary previews and monitor. Database example: 50 vehicles × 365 × 27 = 492,750 response rows/year before indices, metadata and audit; measure real bytes with representative seed data and pg_total_relation_size, not arbitrary assumed capacity. Google Sheets annual response data grows millions of cells at moderate fleet sizes; check actual workbook limits and split by month/quarter if needed. Keep workbook registry flexible; no bulk full-sheet reads. Report photo storage and DB usage monthly.

Threshold actions: 70% investigate growth; 85% company chooses approved archive/capacity plan; 95% prevent nonessential uploads or new optional features, notify responsible owner and activate manual inspection fallback as authorized. Never delete evidence or silently bypass mandatory documentation. No quota circumvention by rotating accounts.

### Official references

- Supabase pricing: https://supabase.com/pricing
- Supabase Edge invocation pricing: https://supabase.com/docs/guides/functions/pricing
- Supabase SMTP limitations: https://supabase.com/docs/guides/auth/auth-smtp
- Cloudflare Pages limits: https://developers.cloudflare.com/pages/platform/limits/
- Cloudflare Pages pricing: https://developers.cloudflare.com/pages/functions/pricing/
- Google storage: https://support.google.com/accounts/answer/6374270
- Google OAuth refresh-token behavior: https://developers.google.com/identity/protocols/oauth2
- Drive scopes: https://developers.google.com/workspace/drive/api/guides/api-specific-auth
- Sheets scopes: https://developers.google.com/workspace/sheets/api/scopes
- Sheets quotas: https://developers.google.com/workspace/sheets/api/limits
- Drive API quotas and April 2027 tier changes: https://developers.google.com/workspace/drive/api/guides/quotas
- Drive quota error / service account ownership: https://developers.google.com/workspace/drive/api/guides/handle-errors
- Sheets file size: https://support.google.com/drive/answer/37603
- Supabase Cron: https://supabase.com/docs/guides/cron
- Supabase scheduled Edge Functions: https://supabase.com/docs/guides/functions/schedule-functions

## 15. Testing strategy and acceptance matrix

All test fixtures fictitious. Use two sites, two supervisors, junior scoped to site A, senior, admin, disabled supervisor, 3 vehicles (one unassigned), published v1/v2 templates and mock Drive/Sheets responses. Test with actual non-service JWTs for authorization. SQL tests use authenticated request context or actual API login; service-role tests cannot prove RLS. CI runs mocks, never production credentials.

| ID | Requirement / test | Expected |
|---|---|---|
| T01 | FR01 invalid login/expired token | Clear error, no protected content |
| T02 | FR02 public signup and self role update attempt | Denied; reset controlled by admin |
| T03 | NFR01 disabled/initial-password user direct REST | No operational data or mutations |
| T04 | FR04 supervisor A reads/creates vehicle B | Denied |
| T05 | FR11 junior A requests site B inspection/photo/export | Denied, no metadata leak |
| T06 | FR11 senior reads submitted across sites, not draft | Correct scope |
| T07 | FR06 missing required item, unknown item, forbidden N/A | 422; no submission |
| T08 | FR06 defect without remark, configured mandatory photo missing | Rejected |
| T09 | FR05 stale draft version | 409, UI retains unsaved edits |
| T10 | FR08 two concurrent submit requests same draft | Same receipt, one outbox/defect set |
| T11 | FR08 two different drafts same vehicle/day/slot | One submitted; other 409 |
| T12 | FR08 response lost after commit | Retry same reference |
| T13 | FR07 invalid mime, oversize, mismatched item/photo, other owner | Rejected |
| T14 | FR07 Drive fails after reservation or upload succeeded but response lost | Retry/reconcile, no duplicate photo or lost evidence |
| T15 | FR07 unauthorized evidence file fetch with guessed ID | Denied, private Drive throughout |
| T16 | FR09 direct UPDATE/DELETE submitted record and child rows | Denied, original preserved |
| T17 | FR19 publish v2, read v1 submissions | Original wording/version unchanged |
| T18 | FR12 scoped defect update and unauthorized transition | Correct state/event or denial |
| T19 | FR09 correction | Original intact, actor/reason/timestamp preserved |
| T20 | FR14 Sheets 429/503, worker crash, lease expiry | Submission succeeds, job retries, stable rows |
| T21 | FR14 lost Sheets response and replay | Same destination rows, not duplicates |
| T22 | FR14 manual sheet row drift | Stop unsafe write, actionable error/rebuild |
| T23 | FR13 local midnight, weekend/exemption, historical fleet change | Correct local date/denominator |
| T24 | FR15 export with malicious CSV formula and site filter | Escaped values and correct scope |
| T25 | FR16 role, submission, correction, defect audit | Traceable actor/time/action, no secrets |
| T26 | NFR02 320/375/768/1440 viewport, keyboard, Sinhala text | Readable, no clipping, accessible controls |
| T27 | NFR03 representative pilot load (agree number) | Measure p95 timings, record failures |
| T28 | NFR04 internet loss during photo/save/final submit | No false success; retry clearly |
| T29 | NFR09 restore backup in isolated local/test environment | IDs, answers, manifests, evidence resolve |
| T30 | NFR10 production CORS/CSP, OAuth revoke/reconnect | Legitimate use succeeds, unauthorized denied |
| T31 | NFR07 quota reached / DB pause | Explicit failure, no data loss; manual fallback |
| T32 | FR02 role revocation during draft update or submission | Transaction rechecks authorization |
| T33 | FR18 checksum verify stored/backup samples | Matching hashes; mismatch flagged |
| T34 | FR19 publication race with child edits | Published version cannot mutate |
| T35 | FR17 integration health endpoints | No secret, retry permission admin-only |

Unit tests: Zod, date formatting, CSV escaping, retry schedule, sanitization, role/scope decision helpers, storage estimator. Integration: migrations reset, RPC rollback, unique indexes, RLS, outbox allocation, adapters. E2E: login → vehicle → inspection draft → answers → photo mock → submit → executive history → defect → report; real Google sandbox smoke test before launch (owner authorized). Manual UAT with actual supervisors, one junior and senior; capture feedback and signoff.

## 16. Development phases and agent execution prompts

Estimate 12–18 solo working days for a solid pilot, subject to client answers and Google setup, not a delivery guarantee. Avoid implementing P1 before P0. Each phase ends at a reviewable checkpoint.

| Phase | Estimate | Deliverables and exit gates |
|---|---|---|
| 0 Discovery | 1–2 days | Confirm actual templates, schedule, roles, owner; document assumptions and decision approvals |
| 1 Foundation | 1–2 days | Vite skeleton, nav/layouts, strict TS, local Supabase, migrations/test fixtures, CI commands; clean build |
| 2 Auth/fleet | 2 days | Roles, admin provisioning/reset, assignment/site CRUD, RLS tests T01–T06 |
| 3 Inspection | 3 days | Seed template, draft, server validation, transaction, immutable record, defects, history; T07–T12/T16–T19 |
| 4 Google integrations | 2–3 days | OAuth bootstrap, mocked and real Drive upload, outbox, fixed row mapping, retries; T13–T15/T20–T22 |
| 5 Executive/report | 1–2 days | Scoped dashboard, schedule snapshot/filters, CSV, defect view, audit, health UI; T23–T25 |
| 6 Hardening | 2–3 days | Mobile/desktop tests, threat tests, backup/restore, capacity, UAT; T26–T35 |
| 7 Deployment/handover | 1 day | Company-owned deployment, production smoke, runbooks, acceptance and maintenance ownership |

For coding agent at each phase:
```text
Read IMPLEMENTATION_PLAN.md, docs/DECISIONS.md, docs/PROGRESS.md and AGENTS.md.
Implement only the current phase. Start by listing files and existing behavior.
Use the acceptance IDs as test tasks. If an assumption is not signed off,
use synthetic/demo defaults behind an explicit config and report the blocker.
Do not access real company credentials or deploy production unless authorized.
Produce a short change summary, commands run/results, limitations, and next steps.
```

Suggested commits: chore:init; feat:auth-and-rls; feat:fleet-assignments; feat:versioned-checklists; feat:transactional-inspections; feat:private-evidence; feat:sheet-outbox; feat:reports; test:security-uat; docs:operations. Commit no generated secrets/dumps. Record actual migration versions.

## 17. Deployment runbook

1. Company creates Supabase Free project in approved region; choose strong DB credential managed by company, enable 2FA, grant developer least access. Do not use production for destructive tests.
2. Link local CLI to correct project after owner approval. Check diff and dry-run migration; apply reviewed migrations with `npx supabase db push`; seed only approved templates/initial admin, not demo data. Confirm anonymous/sign-up disabled and RLS/grants.
3. Deploy individual Edge Functions with `npx supabase functions deploy <name>`; set production secrets via Supabase dashboard/secure CLI input, never paste tokens into plan. Confirm gateway JWT settings and independent verification. Configure OAuth and provision private folders/workbook, then test quota and owner access.
4. Configure scheduled worker and internal credential in Vault; verify scheduled jobs, lease recovery and successful automatic sync. Verify current plan supports chosen scheduler. Use admin manual retry as recovery, not replacement for automatic sync.
5. Company owns Cloudflare Pages project connected to private company repo. Build `npm ci && npm run build`, output dist; set only public VITE config. Use pages.dev default URL; SPA routing fallback (confirm direct refresh /executive and /supervisor paths; add appropriate fallback if deployment requires). Deploy preview without prod secrets; configure production Auth redirect/origins.
6. Bootstrap first admin securely, enroll actual employees and sites/vehicles only after approval. Test each role from different sessions, on real mobile browser and desktop. Produce one controlled test inspection with authorized evidence, verify Sheet row and visibility; use dedicated pilot data/mark test rather than deleting audit history.
7. Confirm privacy/retention, recovery, backups and company designated owner. Document free tier limits and fallback. Record production deployment ID and migration versions in release notes.
8. Rollback frontend to known deploy if needed; DB changes forward-fix or restore from verified backup under approved downtime. Never reset production database as rollback. Keep schema/API compatible across release.

Launch gate: all P0 tests pass, owner confirms checklist and scope, Google consent and ongoing refresh verified, automatic sync smoke passed, backup restoration drill performed, privacy/retention confirmed and company acknowledges no guaranteed uptime/free unlimited storage.

## 18. Operations, backup and incident handling

- Daily designated executive reviews missing inspections, unresolved defects and pending sheet sync; records offline/paper fallback if system unavailable and agrees controlled later import workflow preserving original date/source.
- Company administrator weekly checks Google storage, Supabase DB/egress, sheet capacity, scheduler, auth users and account permissions. Monthly review user access and retention, run verification for sample photo checksums.
- Free-tier backups: do not assume provider automatic downloadable backups or PITR. Create daily/approved cadence logical backup with authorized pg_dump/Supabase db dump tooling on company-controlled machine, including schema/data (and separately supported Auth account recovery metadata/procedure; do not export plaintext credentials). Verify actual tool connection and pooler constraints. Encrypt backup locally before offsite/company Drive storage; preserve encryption recovery keys separately. Export photo manifest with IDs, hashes, sizes, dates plus actual evidence copies to independent company-controlled storage. Sheet alone omits authoritative audit and auth data and is not a backup.
- Free target may require manual daily process and existing company-owned disk; no new cost assumed. Document RPO/RTO and responsible operator, verify restore in isolated environment monthly or agreed cadence. Restore DB, recover/provision accounts securely, check RLS, restore evidence bytes/IDs or controlled mapping, rebuild sheet mirror. Never copy production secrets into test logs.
- Incident: stop affected writes/access if necessary; preserve logs/records, identify owner, rotate compromised tokens, assess impact and notify company according to its policies. No silent deletion or alteration.
- OAuth revoked: owner reconnects with approved client, verify existing app files accessible, requeue jobs, audit recovery.
- Supabase paused/free quota: owner resumes or resolves quota; paper fallback during downtime; synchronize corrected/late records under approved workflow. No artificial traffic to circumvent inactivity policy.
- Google full: warn/stop evidence-required submission until authorized remedy, allow optional no-photo only if explicit policy permits and user confirms removed attachment. Archive after authorized retention decision and verified independent copies; company owns any future paid upgrade.
- Corrections preserve original and document actors; software controls support evidence continuity but do not guarantee legal admissibility or replace safety/inspection policy. Company determines operational vehicle fitness.

## 19. Handover deliverables

- Private source repository, reproducible package lock and migrations, generated DB types.
- Deployed website URL and approved company-owned accounts/resources; no shared secrets in documentation.
- Administrator, supervisor and executive user guides with actual screenshots after implementation.
- Secure infrastructure ownership, OAuth reconnect and credential rotation instructions.
- Test results with failures/known limitations, UAT signoff, migration/release version log.
- Backup/restore verification, Drive evidence manifest, free-tier capacity worksheet and escalation owners.
- Company policy decisions, scope and explicit maintenance arrangement. Development labor, long-term support and new expenses are not promised as unlimited free services.

## 20. Final go/no-go checklist

- [ ] Correct company checklist and additional equipment template confirmed.
- [ ] Supervisor, junior, senior and admin role rules agreed; employee accounts individual.
- [ ] Daily schedule and late/exemption handling approved; historical denominator reliable.
- [ ] Photos optional/mandatory, sign-off and retention approved.
- [ ] All P0 acceptance tests executed and passed (no unsupported claims).
- [ ] No password, service key, production token, personal sample data or public evidence in repository.
- [ ] Private Drive ownership and authorized access tested; Google OAuth remains valid and reconnect documented.
- [ ] Google Sheets automatically receives full record with idempotent retry and reconciliation.
- [ ] Actual storage/bandwidth/DB quota checked, company accepts free-tier availability risk.
- [ ] Offline/manual contingency and backup restore tested.
- [ ] Company accepts pilot, future maintenance and infrastructure ownership.

**Build order:** start with local React/Supabase foundation, use the 27-item road checklist as a provisional seed, build one complete vertical inspection workflow before adding reports. Integrate Google using a mock first; switch to the company OAuth grant only after owner authorizes it. Keep the website simple and reliable.
