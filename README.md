# Seascape Fleet

Private fleet inspections for Seascape Logistics (Pvt) Ltd.

**Phase 6 · Hardening** is ready for local review. The demo uses only synthetic data. The separate
Supabase development mode still needs live authorization, Google sandbox and browser tests. Company
approvals remain open. The standard build stays locked.

## Run the preview

Use the [Node 26 LTS line](https://nodejs.org/en/about/previous-releases) pinned in `.nvmrc` and npm
11.20.0. No credentials or cloud services are needed.

```sh
npm ci
npm run dev
```

Open [the local site](http://127.0.0.1:5173/). To review without a server, use `npm run build:demo`
and open `dist-demo/preview.html`. Keep this file local.

### Review a daily inspection

1. Choose **DEMO-002** in **Today's fleet**, then **New inspection** and **Start inspection**.
   Select a sample driver. Leave the odometer empty if no reading is available.
2. Record OK, Defect or N/A for each item. Add a remark for every defect. Try **Save draft**, return
   to the fleet and select **Continue inspection**. Keep the tab open.
3. Choose **Add photo** beside an item or scroll to **Photo evidence** for the whole inspection. Use
   **Use sample image**, then **Preview**. Try removing it and adding it again before submission.
4. Use **Next section** or open a section directly. Review all 27 responses, enter any additional
   remarks and confirm you performed the sample check. **Submit inspection** displays a demo
   reference. Select **View submitted record** to see the verified image and mock register status.
   Reopen the receipt in **History**.
5. Switch to **Executive** from the profile selector. Open **Inspections** and choose the same
   reference. Add a review note to a defect or append a reasoned correction to the additional
   remarks. The original answers stay visible.
6. To test assignments, switch to **Administrator**, choose **Fleet** and open **Assignments**.
   Cancel a supervisor's assignment and return to the supervisor view. Past submissions remain
   available in history. **Users** accepts fictional email addresses ending in `.invalid`. **Sign-in
   preview** uses generated sample credentials.

**The standalone demo keeps all changes in memory.** Reloading clears drafts, receipts, follow-up
notes, photos, register rows and directory changes. Use synthetic information only. The file never
connects to Auth, Supabase or Google. Heavy equipment stays disabled. The separate local database
path below exercises durable drafts, the outbox and private mock storage.

## Run checks

| Command                   | Scope                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------- |
| `npm run format`          | Format source, scripts and frontend tests                                          |
| `npm run check`           | Format check, lint, unit and server-rendered route tests, strict TS and Vite build |
| `npm run check:discovery` | Deno 2 checks for decision coverage and transcription against the plan             |
| `npm run test:e2e`        | Test navigation at four widths and a 320 px inspection through executive follow-up |
| `npm run check:edge`      | Check formatting, lint and TypeScript for all sixteen Edge Functions with Deno     |
| `npm run test:local`      | Run local Auth, REST and Edge integration tests against a disposable stack         |
| `npm run manifest:create` | Create a SHA-256 evidence backup manifest for a local directory                    |
| `npm run manifest:verify` | Verify restored/stored evidence files against a SHA-256 manifest                   |
| `npm run report:capacity` | Run offline Section 14 capacity estimates and local CSV/sanitization benchmarks    |
| `npm run ci`              | Discovery, Edge, application and browser checks in sequence on a local runner      |
| `npm run build`           | Build the restricted page into `dist/` without the demo records                    |

The browser test uses local Chrome. Set `CHROME_PATH` if it is installed outside the default macOS
or Linux location. No hosted runner or deployment is configured.

## Local database

[Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)
[2.75.0](https://github.com/supabase/cli/releases/tag/v2.75.0) is invoked with npx. It needs
registry access on first use, a working Docker engine and local images. The
[local configuration](supabase/config.toml) disables public sign-up and seeding. The five migrations
enable row-level security, grant scoped reads and restrict business writes to server functions.

Use a disposable local stack. **Reset replaces the local database** and removes local records. The
commands target this project on the local machine.

```sh
npm run db:start
npm run db:reset
npm run db:test
npm run db:types
```

`npm run db:check` runs the same sequence, including the reset. The pgTAP suite rolls its fixtures
back. Type generation replaces `src/types/database.generated.ts` only after successful output from
the local schema. No production project linking or secrets are needed. Do not deploy the current
build or publish demo templates.

## Try individual accounts against local Supabase

This path requires the disposable local database above, Deno 2 with browser bundling support,
registry access and a working Supabase CLI. It accepts only the API at `http://127.0.0.1:54321`. Use
synthetic identities and throwaway credentials throughout. Run the following after
`npm run db:check` succeeds.

1. Run `npm run db:demo` to explicitly activate the provisional road form and mock adapters in the
   local Docker container. This requires a local Unix Docker socket. The reset leaves activation
   off.
2. In one terminal run `npm run functions:local` and leave it running. This creates an ignored
   local-only worker secret in `supabase/functions/.env.worker.local` on first use. Keep this file
   private. The local helper requires mock mode.
3. In another terminal run `npm run test:local`. It creates synthetic Auth accounts and records that
   remain in the disposable database until its next reset. Permission checks use individual access
   tokens. Local setup uses privileged credentials in the setup process only.
4. Run `npm run admin:local`. The hidden prompt expects a temporary password of at least 12
   characters and at most 72 bytes. Note the generated administrator email. The script creates
   `.env.local` with the loopback URL and local anonymous key only if the file is absent. For an
   existing file, check the two public values against `.env.example`. Never put a service key in
   Vite.
5. Stop any demo server on port 5173. Run `npm run dev:pilot` (Vite now bundles `@supabase/auth-js`
   directly) and open [local sign-in](http://127.0.0.1:5173/login). Sign in with either the
   generated email or Employee ID, change the temporary credential, and sign in again. Sessions
   persist across browser refreshes. Production builds (`npm run build`) stay locked unless
   configured with an approved `https://<project>.supabase.co` URL and publishable/anon key.
6. Try the **Fleet** and **Users** screens. Account creation and reset return a temporary credential
   once. If a response is lost, check the account and use a fresh administrator reset after
   verifying the identity. An interrupted credential change can leave a two-minute lock before
   another reset. Check the local Auth user and the audit trail for interrupted setup. For an
   inaccessible test stack, restart with a clean disposable database.

7. For manual testing create a synthetic site, vehicle, driver, supervisor and senior executive.
   Assign the vehicle to the supervisor for today. Use separate sessions, change each initial
   password and follow the inspection steps above. Reopen history after a fresh login. The SQL
   submission creates a single pending sync job.
8. In another terminal run `npm run sync:watch` to process mock jobs every 30 seconds. Use **Refresh
   status** on an inspection detail. Stop the loop with Ctrl+C. To process one batch run
   `npm run sync:local`. Use `npm run reconcile:local` for a batch of jobs last verified over a day
   ago. SQL fixtures roll back. The account scenario and interactive mock uploads remain in this
   disposable local database until reset.

The browser uses individual tokens for scoped reads and Edge Functions for all writes. The local
Auth SDK build and database tests are separate from the mock tests in `npm run check`. See the
[verification record](docs/PROGRESS.md) before relying on any authorization behavior.

## Project references

- [Implementation plan](IMPLEMENTATION_PLAN.md) includes the supplied contract with the account
  address omitted. Provider limits need verification before use.
- [Decision log](docs/DECISIONS.md) tracks the 18 open questions and provisional defaults.
- [Provisional road checklist](docs/demo-road-v1.json) preserves 27 English items.
- [Integration guide](docs/INTEGRATIONS.md) covers local testing, gated owner consent and recovery.
- [Operations and backup runbook](docs/OPERATIONS.md) covers backups, manifests, capacity and
  incidents.
- [UAT checklist](docs/UAT.md) tracks T01–T35 coverage and role-by-role acceptance walkthroughs.
- [Progress](docs/PROGRESS.md) records actual results, remaining checks and the next task.
- [Contributor instructions](AGENTS.md) describe the phase boundaries and privacy rules.
