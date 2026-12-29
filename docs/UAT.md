# Acceptance matrix and manual UAT checklist

**Status: Local engineering complete through Phase 6 · Live release NO-GO.** Use synthetic records
only. Record signed UAT approvals and participant details outside Git; keep only references, roles
and dates in the decision log.

## Automated vs. live verification status (T01–T35)

| ID  | Requirement                           | Automated / authored coverage                      | Live runtime status |
| --- | ------------------------------------- | -------------------------------------------------- | ------------------- |
| T01 | Invalid login / expired token         | Edge unit tests + `auth.test.mjs`                  | Pending local stack |
| T02 | No open signup / self role edit       | `config.toml` + Edge + `authorization.test.sql`    | Pending local stack |
| T03 | Disabled / initial-password blocked   | Edge + `authorization.test.sql` + `auth.test.mjs`  | Pending local stack |
| T04 | Supervisor A blocked from vehicle B   | `inspections.test.sql` + `inspection.test.ts`      | Pending local stack |
| T05 | Junior A blocked from site B          | `reporting.test.sql` + `auth.test.mjs` + demo      | Pending local stack |
| T06 | Senior reads submitted, not drafts    | `authorization.test.sql` + `inspections.mjs`       | Pending local stack |
| T07 | Missing / unknown / forbidden N/A     | `inspections.test.sql` + `inspection.test.ts`      | Pending local stack |
| T08 | Defect remark / mandatory photo       | `inspections.test.sql` + `inspection.test.ts`      | Pending local stack |
| T09 | Stale draft version returns 409       | `inspections.test.sql` + Edge + `inspection.test`  | Pending local stack |
| T10 | Concurrent submit same draft          | `inspections.mjs` + `inspection.test.ts`           | Pending local stack |
| T11 | Competing drafts same vehicle/day     | `inspections.test.sql` + `inspections.mjs`         | Pending local stack |
| T12 | Lost submit response retry            | `inspections.test.sql` + `inspection.test.ts`      | Pending local stack |
| T13 | Bad mime / oversize / wrong item      | `evidence.test.mjs` + `sync.test.sql`              | Pending local stack |
| T14 | Upload failure / lost response retry  | `evidence.test.mjs` + `sync.test.sql`              | Pending local stack |
| T15 | Unauthorized evidence fetch denied    | `evidence.test.mjs` + `sync.test.sql`              | Pending local stack |
| T16 | Submitted records immutable           | `inspections.test.sql` + `inspections.mjs`         | Pending local stack |
| T17 | Publish v2 preserves v1 wording       | `inspections.test.sql` + `inspection.test.ts`      | Pending local stack |
| T18 | Scoped defect state transitions       | `inspections.test.sql` + `inspections.mjs`         | Pending local stack |
| T19 | Reasoned append-only corrections      | `inspections.test.sql` + `inspections.mjs`         | Pending local stack |
| T20 | Sheets 429/503, crash, lease expiry   | `register.test.mjs` + `sync.test.sql`              | Pending Google test |
| T21 | Lost Sheets response replay safety    | `register.test.mjs` + `sync.test.sql`              | Pending Google test |
| T22 | Manual Sheet row drift halts writes   | `register.test.mjs`                                | Pending Google test |
| T23 | Midnight / holiday / fleet transfer   | `reporting.test.sql` + `reporting.test.mjs`        | Pending local stack |
| T24 | Formula-safe CSV + site scope         | `reporting.test.sql` + `reporting.test.mjs`        | Pending local stack |
| T25 | Audit log traceable, no secrets       | `reporting.test.sql` + `reporting.test.mjs`        | Pending local stack |
| T26 | 320–1440 px, keyboard, Sinhala text   | `hardening.test.mjs` + `navigation.test.mjs`       | Pending Chrome run  |
| T27 | Representative pilot load / p95       | `scripts/hardening/capacity-report.mjs` (CPU only) | Pending live load   |
| T28 | Network loss during save/submit/photo | `hardening.test.mjs`                               | Pending device test |
| T29 | Isolated backup/restore drill         | `scripts/backup/manifest.mjs` + `OPERATIONS.md`    | Pending drill       |
| T30 | CORS/CSP headers & OAuth reconnect    | `hardening.test.mjs` + `register.test.mjs`         | Pending preview     |
| T31 | Quota threshold / DB pause handling   | `hardening.test.mjs` + `reporting.test.mjs`        | Pending live check  |
| T32 | Role revocation mid-transaction       | `authorization.test.sql` + `hardening.test.mjs`    | Pending local stack |
| T33 | Checksum verify backup/evidence       | `scripts/backup/manifest.mjs` + `hardening.test`   | Pending drill       |
| T34 | Publication race with child edits     | `inspections.test.sql`                             | Pending local stack |
| T35 | Integration health / admin-only retry | `reporting.test.sql` + `reporting.test.mjs`        | Pending local stack |

Planned pgTAP SQL assertions: **193** across `foundation`, `authorization`, `inspections`, `sync`
and `reporting`. Execute all of them against a disposable local Supabase stack before acceptance.

## Manual UAT walkthrough

Run on real phones (Chrome Android, Safari iOS) and desktop (Chrome, Safari, Edge) against an
owner-approved test environment with **synthetic** data:

1. **Supervisor**
   - Sign in with a temporary password, complete forced password change, sign in again.
   - Verify only assigned road vehicles appear; confirm a second site's vehicle cannot be opened.
   - Start a blank inspection; confirm no answer is preselected. Select Defect without a remark and
     confirm submission is blocked. Add a Sinhala remark, attach a photo, interrupt network briefly
     and retry; verify edits remain intact and no false saved indicator appears.
   - Complete all 27 items, attest and submit. Record reference, refresh and verify locked receipt,
     print view, photo preview and sync status independent of Google delivery.
2. **Junior executive**
   - Verify `/executive` shows only assigned sites and `"No operating schedule is configured"` when
     no snapshot exists. Attempt to open site B's URL directly and confirm denial.
   - Move one defect from Open → Under review with a note; confirm original answer stays unchanged.
   - Export CSV for the current week, open in a spreadsheet app and confirm formula text renders as
     plain text, Sinhala text is readable and site B records are absent.
3. **Senior executive**
   - Verify company-wide submitted records across sites; confirm drafts remain inaccessible.
   - Capture an operating snapshot with one exempted vehicle and a holiday snapshot for another
     site; confirm expected/completed/missing counts match without inventing unconfigured ratios.
   - Append a reasoned correction to additional remarks; verify original remarks remain visible.
   - Confirm `/executive/integrations` shows read-only counts with no retry button and no access to
     `/admin/users` or `/admin/audit`.
4. **Administrator**
   - Provision a test account, confirm temporary password displays once, reset password and disable
     account; confirm active sessions immediately lose access.
   - Check `/admin/audit` includes account, fleet, inspection, defect, correction, schedule and
     export entries with zero emails, tokens or passwords exposed.
   - Check `/admin/integrations` shows queue lag, storage thresholds and workbook year (no IDs).
     Trigger a retry on a dead test job and confirm audit logs `mirror.requeue`.

## Sign-off record (complete outside Git)

| Role                  | Scope confirmed                 | Reference | Date | Result  |
| --------------------- | ------------------------------- | --------- | ---- | ------- |
| Company owner         | A01–A18, checklist, free-tier   | Pending   | —    | Pending |
| Operations / Senior   | Dashboard, schedule, defects    | Pending   | —    | Pending |
| Junior executive      | Site scoping, CSV export        | Pending   | —    | Pending |
| Field supervisor      | Mobile usability, photo, retry  | Pending   | —    | Pending |
| Systems administrator | Accounts, audit, backup, health | Pending   | —    | Pending |
