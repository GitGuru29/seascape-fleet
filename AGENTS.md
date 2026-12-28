# Seascape Fleet

Read [the plan](IMPLEMENTATION_PLAN.md), [decisions](docs/DECISIONS.md) and
[progress](docs/PROGRESS.md) before changing files. Inspect the checkout, its instructions and
outstanding changes. Preserve existing work.

- Implement one requested phase at a time. End at a reviewable checkpoint.
- Keep unapproved assumptions in explicitly labeled local demo data. Use synthetic records and mock
  Google services. Never publish provisional templates to production.
- Keep personal records, client forms, signed approvals, credentials and evidence outside Git.
  Record approval references and roles only.
- Follow the plan's database, authorization and evidence boundaries. Never put server credentials in
  a frontend or grant clients business writes.
- Run formatting, lint, type checks, tests and relevant security and migration checks. Update the
  decision log and progress with commands, outcomes, SQL/API changes, outstanding blockers and the
  next task. Distinguish checks that did not run.
- Production launch requires the gates in sections 2, 17 and 20. Obtain explicit owner authorization
  before changing cloud resources, deploying or incurring cost.
