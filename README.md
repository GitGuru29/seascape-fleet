# Seascape Fleet

Private, online fleet inspections for Seascape Logistics (Pvt) Ltd.

**Phase 0 · Discovery.** Company policy decisions are pending. The repository currently contains the
project contract, a proposed road checklist and discovery checks. Application development starts in
Phase 1.

## Review the proposed pilot

1. Read the [company questions and proposed rules](docs/DECISIONS.md).
2. Compare the [27 provisional road items](docs/demo-road-v1.json) with a blank approved form. Heavy
   equipment remains disabled.
3. Record company decisions by ID in the log. Keep completed forms, customer records, approval
   evidence and credentials outside the repository.
4. See [progress](docs/PROGRESS.md) for the status of each check and the next checkpoint.

The [implementation plan](IMPLEMENTATION_PLAN.md) is the supplied version 1.0 with the company
account address omitted. Its provider limits and SQL examples still need verification before
operational use. Read [AGENTS.md](AGENTS.md) before contributing.

## Check the discovery files

Run these commands from the project root with Deno 2. The checks use local files only. They verify
the decision register and provisional template against the plan. The supplied plan retains its
source formatting.

```sh
deno fmt --check --line-width 100 README.md AGENTS.md docs tests/discovery
deno lint tests/discovery
deno check tests/discovery/plan_test.ts
deno test --allow-read=IMPLEMENTATION_PLAN.md,docs/DECISIONS.md tests/discovery
```
