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
  assert.equal(config.match(/^enable_signup = false$/gm)?.length, 2);
  assert.doesNotMatch(config, /^enable_(signup|anonymous_sign_ins) = true/m);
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
