# Operations, backup and incident runbook

**Production status: NO-GO.** Company decisions A01–A18, live runtime verification, Google sandbox
validation and explicit owner authorization remain open under sections 2, 17 and 20 of
[IMPLEMENTATION_PLAN.md](../IMPLEMENTATION_PLAN.md). This runbook covers the prepared procedures for
pilot operation and isolated recovery drills.

## Daily, weekly and monthly cadence

- **Daily (designated executive)**: Review `/executive` for uninspected scheduled vehicles (when
  operating snapshots are configured), open defects and register sync status. Activate approved
  paper fallback if the website or database is unavailable; track paper inspections separately so
  original dates are preserved.
- **Weekly (company administrator)**: Check `/admin/integrations` for pending/dead jobs, queue lag,
  database size and photo storage thresholds (70% investigate, 85% company capacity decision, 95%
  pause nonessential uploads). Check Supabase dashboard quotas, scheduler execution, Google Drive
  remaining space and active employee accounts.
- **Monthly (company administrator)**: Review active user list and site memberships, inspect
  `/admin/audit` for unexpected role/scope/export/requeue events, verify sample evidence checksums
  with the manifest tool below and perform an isolated restore drill if approved.

## Free-tier backup and restore procedure (FR18 / NFR09)

Do not assume downloadable automatic backups or PITR on free plans. Run backups on a
company-controlled workstation using authorized credentials stored outside Git and outside the
frontend:

1. **Logical database dump**: Using authorized PostgreSQL credentials (`pg_dump` or
   `npx supabase db dump`), export schema and data to encrypted storage outside the repository. Note
   that Auth user hashes and provider secrets require separate company-managed recovery procedures;
   never export plaintext passwords.
2. **Evidence export and manifest**: Copy the Drive evidence directory (via owner-approved tooling)
   to independent company-controlled encrypted storage, then generate a SHA-256 manifest:

   ```sh
   node scripts/backup/manifest.mjs create /secure/path/evidence /secure/path/manifest-YYYY-MM-DD.json
   ```

   Verify integrity immediately and during periodic checks:

   ```sh
   node scripts/backup/manifest.mjs verify /secure/path/evidence /secure/path/manifest-YYYY-MM-DD.json
   ```

   The tool rejects symlinks, path traversal and duplicate manifest entries, and exits non-zero if
   any file is missing, mismatched or unexpectedly added.

3. **Encrypt and separate keys**: Encrypt the SQL dump, manifest and evidence copies before storing
   them offsite. Keep decryption keys with a separate designated custodian. Google Sheets mirrors
   are **not** backups (they omit audit logs, drafts, accounts and Auth state).
4. **Isolated restore drill (T29 / T33)**: Restore the dump into a disposable empty local/test
   Supabase database (never production). Re-provision/recover Auth users securely without reusing
   plaintext credentials. Verify RLS isolation across two sites using individual sessions, run
   `manifest.mjs verify` against restored evidence files, confirm IDs/hashes/bytes match
   `inspection_photos` and rebuild the register mirror only after checking workbook row keys.
5. **RPO/RTO note**: The proposed 24-hour RPO and next-business-day RTO are targets only and cannot
   be promised until the company assigns an operator and completes a real restore drill.

## Capacity modeling (NFR07 / T27 / T31)

Run the offline estimator and local CPU benchmark:

```sh
npm run report:capacity
```

It models Section 14 scenarios (30, 50 and 100 vehicles/day) against published reference limits (500
MB DB, 5 GB egress, 15 GB shared Drive, 20M Sheets cells) and measures local CSV export and metadata
sanitization latency. Thresholds do not trigger automatic billing upgrades or deletions. Live pilot
p95 timings on target phones and 4G must be measured separately during UAT.

## Security headers and deployment checks (T30)

- [public/_headers](../public/_headers) ships strict defaults (`X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`,
  `Permissions-Policy: camera=(), geolocation=(), microphone=()`,
  `Cache-Control: private, no-store`, no `unsafe-inline`, no `unsafe-eval`, no wildcard origins).
  Because photo capture uses `<input type="file" capture="environment">` (OS picker, not
  `getUserMedia`), keeping `camera=()` is deliberate unless live camera streaming is introduced
  later.
- [public/_redirects](../public/_redirects) provides SPA fallback (`/* /index.html 200`).
- **Before enabling any production origin**, supply only the exact approved
  `VITE_SUPABASE_URL=https://<project>.supabase.co` and public `VITE_SUPABASE_PUBLISHABLE_KEY`
  during `npm run build`. `vite.config.ts` validates the origin and public key and automatically
  updates `dist/_headers` from `connect-src 'self';` to
  `connect-src 'self' https://<project>.supabase.co;` (keeping `public/_headers` strictly `'self'`).
  Unconfigured or invalid builds stay locked at `"Sign-in is unavailable"`. Configure matching exact
  origins in Edge Function `ALLOWED_ORIGINS` (never `*` or `null`). Verify headers and CORS
  preflight against the deployed preview.

## Incident handling

- **Compromised credential or device**: Immediately disable the profile via `/admin/users` (bans
  Auth user and invalidates sessions), rotate any exposed server secrets in Supabase secret manager,
  inspect `/admin/audit` for suspicious actions and record the incident outside Git.
- **Google OAuth revoked (`INVALID_GRANT`)**: Keep submissions running (they remain authoritative in
  PostgreSQL). Have the designated company owner re-run the isolated consent flow in
  [INTEGRATIONS.md](INTEGRATIONS.md) using the same OAuth app, import the new refresh token server
  side, verify access to existing private files and requeue dead jobs from `/admin/integrations`.
- **Supabase paused or free quota reached**: Resume through the company-owned dashboard (never send
  synthetic keep-alive traffic). Use approved paper fallback while unavailable; preserve original
  inspection dates when reconciling afterward.
- **Google Drive full**: Warn users and pause nonessential uploads under company policy; never
  delete submitted evidence automatically. Archive only after approved retention sign-off and
  verified independent copies.
- **Sheet row drift**: Stop automatic writes, inspect mismatched keys using
  `scripts/reconcile/check.mjs`, repair or rebuild deliberately under owner review and only then
  requeue affected jobs.
