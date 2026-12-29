import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync("supabase/migrations/0001_core.sql", "utf8");
const config = readFileSync("supabase/config.toml", "utf8");

test("foundation migration covers every created table with RLS and revocations", () => {
  const tables = [...migration.matchAll(/^create table (\w+\.\w+)/gm)].map((match) => match[1]);
  const rls = [...migration.matchAll(/^alter table (\w+\.\w+) enable row level security;/gm)].map(
    (match) => match[1],
  );
  const revoked = migration
    .match(/revoke all on table\s+([\s\S]+?)\s+from public, anon, authenticated;/)?.[1]
    ?.split(/,\s+/);
  assert.equal(tables.length, 21);
  assert.deepEqual(rls, tables);
  assert.deepEqual(revoked, tables);
  assert.match(migration, /^begin;[\s\S]*commit;\s*$/);
  assert.doesNotMatch(migration, /^\s*(grant |create policy |insert into )/im);
});

test("the local API exposes only public and has no open enrollment or automatic seed", () => {
  assert.match(config, /^schemas = \["public"\]$/m);
  assert.match(config, /\[auth\][\s\S]*?^enable_signup = false$/m);
  assert.match(
    config,
    /\[auth\.email\][\s\S]*?^enable_signup = true$/m,
    "GoTrue disables password sign-in entirely if auth.email.enable_signup is false",
  );
  assert.match(config, /^enable_anonymous_sign_ins = false$/m);
  assert.match(config, /\[db.seed\]\s+enabled = false/);
});

test("authorization migration explicitly limits all public RPCs and exposes no client writes", () => {
  const sql = readFileSync("supabase/migrations/0002_authorization.sql", "utf8");
  const rpcs = [...sql.matchAll(/create function public\.(\w+)\(/g)].map((m) => m[1]);
  const revoke = sql.match(
    /revoke all on function public\.staff_context[\s\S]+?from public,anon,authenticated;/,
  )?.[0];
  const grant = sql.match(
    /grant execute on function public\.staff_context[\s\S]+?to service_role;/,
  )?.[0];
  assert.equal(rpcs.length, 7);
  for (const rpc of rpcs) {
    assert.ok(revoke?.includes("public." + rpc + "("), rpc);
    assert.ok(grant?.includes("public." + rpc + "("), rpc);
  }
  assert.doesNotMatch(
    sql,
    /create policy [^;]+for (?:insert|update|delete|all)|grant (?:insert|update|delete)/i,
  );
  const policies = [...sql.matchAll(/^create policy (.+)$/gm)];
  assert.equal(policies.length, 14);
  assert.ok(policies.every((p) => p[0].includes("for select to authenticated")));
  assert.match(sql, /s\.created_at>=p\.valid_after/);
  assert.match(sql, /role_of_me\(\)='supervisor' and i.supervisor_id=auth\.uid\(\)/);
});

test("inspection RPCs are service-only with fixed search paths and local activation", () => {
  const sql = readFileSync("supabase/migrations/0003_inspection_rpc.sql", "utf8");
  assert.match(sql, /^begin;[\s\S]*commit;\s*$/);
  const grants = sql.match(
    /grant execute on function public\.create_draft[^;]+to service_role;/,
  )?.[0];
  const revoke = sql.match(
    /revoke all on function public\.create_draft[^;]+from public,anon,authenticated;/,
  )?.[0];
  const names = [...sql.matchAll(/create function public\.(\w+)\(/g)].map((m) => m[1]);
  assert.equal(names.length, 6);
  for (const name of names) {
    assert.ok(grants?.includes("public." + name + "(uuid,uuid,jsonb)"));
    assert.ok(revoke?.includes("public." + name + "(uuid,uuid,jsonb)"));
  }
  assert.equal(sql.match(/security definer set search_path=''/g)?.length, 7);
  assert.doesNotMatch(
    sql,
    /grant (insert|update|delete)|for (insert|update|delete) to authenticated/i,
  );
  assert.match(sql, /where id=p_id and supervisor_id=p_actor for update/);
  for (const fn of [
    "inspection-draft",
    "submit-inspection",
    "defect-update",
    "correction",
    "template-publish",
  ]) {
    assert.ok(config.includes("[functions." + fn + "]\nverify_jwt = true"));
  }
});
test("inactive migration seed exactly matches all 27 unsuggested road items", () => {
  const source = JSON.parse(readFileSync("docs/demo-road-v1.json", "utf8")) as {
    roadChecklist: { items: { code: string; section: string; labelEn: string }[] };
  };
  const seed = readFileSync("supabase/migrations/0004_seed_templates.sql", "utf8");
  const rows = [...seed.matchAll(/\(tid,'([^']+)','([^']+)','([^']+)',null,(\d+)\)/g)].map((m) =>
    m.slice(1),
  );
  assert.deepEqual(
    rows,
    source.roadChecklist.items.map((k, i) => [k.code, k.section, k.labelEn, String(i + 1)]),
  );
  assert.match(
    seed,
    /revoke all on function private.install_road_demo\(\) from public,anon,authenticated,service_role/,
  );
  assert.doesNotMatch(seed, /(?:perform|select) private.install_road_demo/);
  for (const file of [
    "foundation",
    "authorization",
    "inspections",
    "sync",
    "reporting",
    "fleet_assets",
    "dual_login",
    "equipment_templates",
  ]) {
    const suite = readFileSync("supabase/tests/database/" + file + ".test.sql", "utf8");
    assert.equal(
      Number(suite.match(/select plan\((\d+)\)/)?.[1]),
      suite.match(/^select (?:ok|is|throws_ok)\(/gm)?.length,
    );
    assert.match(suite, /^begin;[\s\S]*rollback;\s*$/);
  }
});
test("Phase 4 provider tables are private and only the internal worker has independent authentication", () => {
  const sql = readFileSync("supabase/migrations/0005_sync_and_audit.sql", "utf8");
  assert.match(sql, /^begin;[\s\S]*commit;\s*$/);
  const names = [...sql.matchAll(/create function public\.(\w+)\(/g)].map((m) => m[1]);
  const grants = sql.match(
    /grant execute on function public\.photo_mutate[^;]+to service_role;/,
  )?.[0];
  const revokes = sql.match(
    /revoke all on function public\.photo_mutate[^;]+from public,anon,authenticated;/,
  )?.[0];
  assert.equal(names.length, 9);
  for (const name of names) {
    assert.ok(grants?.includes("public." + name + "("));
    assert.ok(revokes?.includes("public." + name + "("));
  }
  const tables = [...sql.matchAll(/^create table (private\.\w+)/gm)].map((m) => m[1]);
  assert.equal(tables.length, 5);
  for (const t of tables) {
    assert.ok(sql.includes("alter table " + t + " enable row level security;"));
    assert.ok(
      sql
        .match(
          /revoke all on private\.integration_mode[^;]+from public,anon,authenticated,service_role;/,
        )?.[0]
        .includes(t!),
    );
  }
  assert.equal(sql.match(/security definer set search_path=''/g)?.length, 9);
  assert.match(sql, /for update of j skip locked/);
  assert.match(sql, /lease_token=p_token and locked_until>now\(\)/);
  for (const name of ["evidence-content", "upload-evidence"])
    assert.ok(config.includes("[functions." + name + "]\nverify_jwt = true"));
  assert.ok(config.includes("[functions.sync-worker]\nverify_jwt = false"));
  assert.ok(config.includes("[functions.sign-in]\nverify_jwt = false"));
  assert.equal(config.match(/verify_jwt = false/g)?.length, 2);
});

test("Phase 5 reporting, audit and health RPCs are service-only with immutable past schedules", () => {
  const sql = readFileSync("supabase/migrations/0006_reporting_and_health.sql", "utf8");
  assert.match(sql, /^begin;[\s\S]*commit;\s*$/);
  const tables = [...sql.matchAll(/^create table (public\.\w+)/gm)].map((m) => m[1]);
  assert.deepEqual(tables, ["public.schedule_days", "public.daily_schedule_snapshots"]);
  for (const t of tables) {
    assert.ok(sql.includes("alter table " + t + " enable row level security;"));
  }
  assert.match(
    sql,
    /revoke all on table public\.schedule_days, public\.daily_schedule_snapshots\s+from public, anon, authenticated;/,
  );
  assert.doesNotMatch(
    sql,
    /create policy [^;]+for (?:insert|update|delete|all)|grant (?:insert|update|delete)/i,
  );
  const names = [...sql.matchAll(/create function public\.(\w+)\(/g)].map((m) => m[1]);
  const grants = sql.match(
    /grant execute on function public\.capture_schedule_day[\s\S]+?to service_role;/,
  )?.[0];
  const revokes = sql.match(
    /revoke all on function public\.capture_schedule_day[\s\S]+?from public, anon, authenticated;/,
  )?.[0];
  assert.equal(names.length, 6);
  for (const name of names) {
    assert.ok(grants?.includes("public." + name + "("), name);
    assert.ok(revokes?.includes("public." + name + "("), name);
  }
  assert.equal(sql.match(/security definer set search_path = ''/g)?.length, 6);
  assert.match(sql, /before update or delete on public\.schedule_days/);
  assert.match(sql, /before update or delete on public\.daily_schedule_snapshots/);
  for (const name of [
    "executive-overview",
    "schedule-snapshot",
    "report-export",
    "audit-log",
    "integration-health",
  ]) {
    assert.ok(config.includes("[functions." + name + "]\nverify_jwt = true"), name);
  }
  assert.equal(config.match(/verify_jwt = false/g)?.length, 2);
});

test("migration 0007 locks fleet writes strictly to admin and adds industrial asset columns", () => {
  const sql = readFileSync("supabase/migrations/0007_fleet_assets_and_admin_lock.sql", "utf8");
  assert.match(sql, /^begin;[\s\S]*commit;\s*$/);
  assert.match(sql, /create type public\.asset_type as enum/);
  assert.match(sql, /if private\.require_actor\(p_actor, p_session\) <> 'admin' then/);
  assert.match(sql, /p_operation in \('admin-users', 'fleet-mutate'\) and r <> 'admin'/);
  assert.match(
    sql,
    /category := private\.category_for_asset_type|cat := private\.category_for_asset_type/,
  );
  assert.match(
    sql,
    /revoke all on function public\.staff_context[\s\S]+?from public, anon, authenticated;/,
  );
  assert.match(sql, /grant execute on function public\.staff_context[\s\S]+?to service_role;/);
});

test("migration 0008 adds employee_code, pre-auth rate limiting and service-only resolver", () => {
  const sql = readFileSync("supabase/migrations/0008_dual_login_and_session.sql", "utf8");
  assert.match(sql, /^begin;[\s\S]*commit;\s*$/);
  assert.match(sql, /add column employee_code text/);
  assert.match(sql, /grant select\(employee_code\) on public\.profiles to authenticated;/);
  assert.match(sql, /create table private\.login_limits/);
  assert.match(sql, /alter table private\.login_limits enable row level security;/);
  assert.match(
    sql,
    /revoke all on private\.login_limits from public, anon, authenticated, service_role;/,
  );
  assert.match(sql, /create function public\.resolve_employee_login\(/);
  assert.match(sql, /revoke all on function public\.resolve_employee_login\(text, text\)/);
  assert.match(sql, /grant execute on function public\.resolve_employee_login\(text, text\)/);
});

test("migration 0009 matches forklift and loader provisional JSON specs with no auto-install", () => {
  const sql = readFileSync("supabase/migrations/0009_equipment_templates.sql", "utf8");
  const forklift = JSON.parse(readFileSync("docs/demo-forklift-v1.json", "utf8")) as {
    demoOnly: boolean;
    productionApproved: boolean;
    checklist: { items: { code: string }[] };
  };
  const loader = JSON.parse(readFileSync("docs/demo-loader-v1.json", "utf8")) as {
    demoOnly: boolean;
    productionApproved: boolean;
    checklist: { items: { code: string; invertPolarity?: boolean }[] };
  };
  assert.match(sql, /^begin;[\s\S]*commit;\s*$/);
  assert.equal(forklift.demoOnly, true);
  assert.equal(forklift.productionApproved, false);
  assert.equal(forklift.checklist.items.length, 31);
  assert.equal(loader.demoOnly, true);
  assert.equal(loader.productionApproved, false);
  assert.equal(loader.checklist.items.length, 14);
  for (const item of forklift.checklist.items) {
    assert.ok(sql.includes(`'${item.code}'`), item.code);
  }
  for (const item of loader.checklist.items) {
    assert.ok(sql.includes(`'${item.code}'`), item.code);
  }
  assert.deepEqual(
    loader.checklist.items.filter((i) => i.invertPolarity).map((i) => i.code),
    ["eq.unusual_noises"],
  );
  assert.match(
    sql,
    /revoke all on function private\.install_equipment_demos\(\)\s+from public, anon, authenticated, service_role;/,
  );
  assert.doesNotMatch(sql, /(?:perform|select) private\.install_equipment_demos/);
});
