# Seascape Fleet

Private fleet inspections for Seascape Logistics (Pvt) Ltd.

**Phase 1 · Foundation** includes a read-only local preview. All six illustrated vehicles and their
inspection statuses are synthetic. Company approvals, authentication, data entry and integrations
remain pending. The default build shows a restricted-access page.

## Run the preview

Use the [Node 26 LTS line](https://nodejs.org/en/about/previous-releases) pinned in `.nvmrc` and npm
11.20.0. No credentials or cloud services are needed.

```sh
npm ci
npm run dev
```

Open [the local site](http://127.0.0.1:5173/). Search for a truck or vehicle ID, filter by
inspection status and select a card. Open the provisional road checklist to explore its six
sections. Use the profile selector to preview the executive and administrator layouts. The selector
changes the fictional view only.

For a visual review without a local server, run `npm run build:demo` and open
`dist-demo/preview.html` in a browser. This file contains the example UI, bundled fonts and
illustrations. It never reads or stores records. Keep it local. The operational website will require
a connection.

## Run checks

| Command                   | Scope                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------- |
| `npm run format`          | Format source, scripts and frontend tests                                             |
| `npm run check`           | Format check, lint, unit and server-rendered route tests, strict TS and Vite build    |
| `npm run check:discovery` | Deno 2 checks for decision coverage and transcription against the plan                |
| `npm run test:e2e`        | Build the visual preview and exercise navigation and filters in Chrome at four widths |
| `npm run ci`              | Discovery, application and browser checks in sequence on a local runner               |
| `npm run build`           | Build the restricted page into `dist/` without the demo records                       |

The browser test uses local Chrome. Set `CHROME_PATH` if it is installed outside the default macOS
or Linux location. No hosted runner or deployment is configured.

## Local database

[Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)
[2.75.0](https://github.com/supabase/cli/releases/tag/v2.75.0) is invoked with npx. It needs
registry access on first use, a working Docker engine and local images. The
[local configuration](supabase/config.toml) disables public sign-up and seeding. The initial
migration enables RLS and revokes client privileges. Scoped read policies and transactional RPCs
follow in later phases.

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

## Project references

- [Implementation plan](IMPLEMENTATION_PLAN.md) includes the supplied contract with the account
  address omitted. Provider limits need verification before use.
- [Decision log](docs/DECISIONS.md) tracks the 18 open questions and provisional defaults.
- [Provisional road checklist](docs/demo-road-v1.json) preserves 27 English items.
- [Progress](docs/PROGRESS.md) records actual results, remaining checks and the next task.
- [Contributor instructions](AGENTS.md) describe the phase boundaries and privacy rules.
