import { test } from "node:test";
import assert from "node:assert/strict";
import { handler, type Operation } from "../../supabase/functions/_shared/handler.ts";
import { accounts, fleet, password } from "../../supabase/functions/_shared/contracts.ts";
import { localConfig, productionConfig } from "../../src/features/auth/provider.ts";
import { applySupabaseCsp } from "../../vite.config.ts";

const id = () => crypto.randomUUID();
const actor = id(),
  target = id(),
  session = id();
const config = {
  url: "http://127.0.0.1:54321",
  anon: id(),
  service: id(),
  origins: ["http://127.0.0.1:5173"],
};
const bearer = () => [id(), btoa(JSON.stringify({ session_id: session })), id()].join(".");
const create = {
  action: "create",
  idempotencyKey: id(),
  email: "test@example.invalid",
  displayName: "Test supervisor",
  role: "supervisor",
  scope: [],
};
const reset = { action: "reset", userId: target, version: 1, idempotencyKey: id() };
const site = {
  action: "create",
  idempotencyKey: id(),
  entity: "sites",
  data: { name: "Test depot", active: true, activeFrom: "2026-12-29", activeUntil: null },
};
type Call = { path: string; body: Record<string, unknown> };
function mock(
  operation: Operation,
  respond: (call: Call) => Response | undefined = () => undefined,
) {
  const calls: Call[] = [];
  const route = handler(operation, config, async (url, init) => {
    const path = url.slice(config.url.length);
    const body = JSON.parse(String(init.body ?? "{}"));
    const call = { path, body };
    calls.push(call);
    const supplied = respond(call);
    if (supplied) return supplied;
    if (path === "/auth/v1/user")
      return Response.json({ id: actor, email: "test@example.invalid" });
    if (path.includes("grant_type"))
      return Response.json({ user: { id: actor }, access_token: bearer() });
    if (path.endsWith("begin_provision")) return Response.json({ reserved: true });
    if (path.endsWith("staff_context")) return Response.json({ role: "admin" });
    return Response.json({ id: target, version: 2 });
  });
  return {
    calls,
    send: (data: unknown, token = bearer(), origin = config.origins[0]!, method = "POST") =>
      route(
        new Request(config.url + "/functions/v1/" + operation, {
          method,
          headers: {
            origin,
            Authorization: token ? "Bearer " + token : "",
            "content-type": "application/json",
          },
          body: JSON.stringify(data),
        }),
      ),
  };
}

test("T01 missing/expired identity and disallowed origins return safe, uncached responses", async () => {
  const { calls, send } = mock("admin-users", () =>
    Response.json({ message: config.service }, { status: 401 }),
  );
  assert.equal((await send(create, "")).status, 401);
  assert.equal((await send(create, bearer(), "https://outside.invalid")).status, 403);
  assert.equal(calls.length, 0);
  const expired = await send(create);
  assert.equal(expired.status, 401);
  assert.equal(expired.headers.get("Cache-Control"), "private, no-store");
  assert.ok(!(await expired.text()).includes(config.service));
  assert.equal(calls.length, 1);
});
test("T02/T04 client identity overrides, role changes, unknown fields and malformed dates are rejected", async () => {
  const endpoint = mock("admin-users");
  assert.equal((await endpoint.send({ ...create, actorId: actor })).status, 422);
  assert.equal((await endpoint.send({ ...create, displayName: "x".repeat(17000) })).status, 422);
  assert.ok(!endpoint.calls.some((c) => c.path.includes("/admin/")));
  assert.equal(accounts.safeParse({ ...create, role: "junior" }).success, false);
  assert.equal(accounts.safeParse({ ...create, scope: [id()] }).success, false);
  assert.equal(
    fleet.safeParse({ ...site, data: { ...site.data, activeUntil: "2026-02-30" } }).success,
    false,
  );
  assert.equal(
    fleet.safeParse({ ...site, data: { ...site.data, activeUntil: "2025-01-01" } }).success,
    false,
  );
  assert.equal(fleet.safeParse({ ...site, role: "senior" }).success, false);
  assert.equal(fleet.safeParse({ ...site, entity: "profiles" }).success, false);
  assert.equal(password.safeParse({ newPassword: actor, temporaryPassword: actor }).success, false);
});
test("T02/T03 supervisor, senior and inactive/pending access stop before fleet side effects", async () => {
  for (const op of ["admin-users", "fleet-mutate"] as const) {
    for (const context of [
      Response.json({ role: "supervisor" }),
      Response.json({ role: "senior" }),
      Response.json({ code: "42501" }, { status: 403 }),
    ]) {
      const { calls, send } = mock(op, (c) =>
        c.path.endsWith("staff_context") ? context : undefined,
      );
      assert.equal((await send(op === "admin-users" ? create : site)).status, 403);
      assert.equal(calls.length, 2);
    }
  }
});
test("verified identity is forwarded to the restricted RPC and provider secrets are excluded", async () => {
  const { send, calls } = mock("admin-users");
  const response = await send(create);
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.ok(result.temporaryPassword.length >= 24);
  const scope = calls.find((c) => c.path.endsWith("admin_change_scope"))!;
  assert.equal(scope.body.p_actor, actor);
  assert.equal(scope.body.p_session, session);
  assert.ok(!JSON.stringify(scope).includes(result.temporaryPassword));
  assert.ok(!JSON.stringify(scope).includes(create.email));
});
test("duplicate provisioning requests never reach Auth Admin or issue a second password", async () => {
  for (const response of [
    Response.json({ id: target, replayed: true }),
    Response.json({ code: "40001" }, { status: 500 }),
  ]) {
    const { send, calls } = mock("admin-users", (c) =>
      c.path.endsWith("begin_provision") ? response : undefined,
    );
    const result = await send(create);
    assert.equal(result.status, 409);
    assert.ok(!calls.some((c) => c.path.includes("/admin/")));
    assert.ok(!JSON.stringify(calls).includes(create.email));
    assert.ok(!(await result.text()).includes("temporaryPassword"));
  }
});
test("failed provisioning bans the new Auth identity and records remediation", async () => {
  const { send, calls } = mock("admin-users", (c) =>
    c.path.endsWith("admin_change_scope")
      ? Response.json({ code: "42501" }, { status: 403 })
      : undefined,
  );
  const r = await send(create);
  assert.equal(r.status, 503);
  assert.ok(calls.some((c) => c.path.endsWith(target) && c.body.ban_duration));
  assert.ok(calls.at(-1)?.path.endsWith("account_remediation"));
  assert.ok(!(await r.text()).includes("temporaryPassword"));
});
test("admin resets and disable block profile access before Auth calls, no reset replay", async () => {
  for (const action of ["disable", "reset"]) {
    const { send, calls } = mock("admin-users");
    assert.equal((await send({ ...reset, action })).status, 200);
    assert.ok(calls[2]?.path.endsWith("admin_change_scope"));
    assert.ok(calls[3]?.path.endsWith(target));
    if (action === "reset") assert.ok(calls[4]?.path.endsWith("password_finish"));
  }
  const { send, calls } = mock("admin-users", (c) =>
    c.path.endsWith("admin_change_scope") ? Response.json({ replayed: true }) : undefined,
  );
  assert.equal((await send(reset)).status, 409);
  assert.ok(!calls.some((c) => c.path.includes("/admin/")));
});
test("password changes require verified current credentials matching the signed-in user", async () => {
  const body = { temporaryPassword: id(), newPassword: id() };
  const denied = mock("change-password", (c) =>
    c.path.includes("grant_type")
      ? Response.json({ user: { id: target }, access_token: bearer() })
      : undefined,
  );
  assert.equal((await denied.send(body)).status, 403);
  assert.ok(!denied.calls.some((c) => c.path.endsWith("password_begin")));
  const ok = mock("change-password");
  assert.equal((await ok.send(body)).status, 200);
  assert.deepEqual(
    ok.calls.slice(3).map((c) => c.path),
    [
      "/rest/v1/rpc/password_begin",
      "/auth/v1/user",
      "/rest/v1/rpc/password_finish",
      "/auth/v1/logout?scope=local",
    ],
  );
  const failed = mock("change-password", (c) =>
    c.path.endsWith("password_finish") ? Response.json({}, { status: 503 }) : undefined,
  );
  assert.equal((await failed.send(body)).status, 503);
  assert.ok(failed.calls.some((c) => c.path.endsWith("account_remediation")));
});
test("fleet endpoint rechecks service errors and sanitizes conflicts", async () => {
  for (const [code, status] of [
    ["40001", 409],
    ["23P01", 409],
    ["42501", 403],
    ["P0429", 429],
    ["23514", 422],
  ] as const) {
    const endpoint = mock("fleet-mutate", (c) =>
      c.path.endsWith("fleet_mutate")
        ? Response.json({ code, message: config.service }, { status: 400 })
        : undefined,
    );
    const res = await endpoint.send(site);
    assert.equal(res.status, status);
    assert.ok(!(await res.text()).includes(config.service));
  }
});
test("pilot configuration accepts only local URLs and public keys", () => {
  assert.equal(localConfig("https://example.invalid", "sb_publishable_example"), null);
  assert.equal(localConfig(config.url, config.service), null);
  assert.equal(localConfig(config.url, "sb_secret_not_public"), null);
  assert.equal(localConfig(config.url, "sb_publishable_"), null);
  assert.deepEqual(localConfig(config.url, "sb_publishable_example"), {
    url: config.url,
    key: "sb_publishable_example",
  });
});

test("production configuration and CSP allow only an exact approved Supabase HTTPS origin", () => {
  const anonJwt = ["hdr", btoa(JSON.stringify({ role: "anon" })), "sig"].join(".");
  const serviceJwt = ["hdr", btoa(JSON.stringify({ role: "service_role" })), "sig"].join(".");
  assert.deepEqual(productionConfig("https://Abc-123.supabase.co/", "sb_publishable_public"), {
    url: "https://abc-123.supabase.co",
    key: "sb_publishable_public",
  });
  assert.deepEqual(productionConfig("https://abc-123.supabase.co", anonJwt), {
    url: "https://abc-123.supabase.co",
    key: anonJwt,
  });
  for (const badUrl of [
    undefined,
    "",
    "http://abc-123.supabase.co",
    "http://127.0.0.1:54321",
    "https://example.invalid",
    "https://evil.abc-123.supabase.co",
    "https://supabase.co",
    "https://-bad.supabase.co",
    "https://abc-123.supabase.co:8443",
    "https://abc-123.supabase.co/rest/v1",
    "https://abc-123.supabase.co?x=1",
    "https://abc-123.supabase.co#frag",
    "https://user:pass@abc-123.supabase.co",
  ]) {
    assert.equal(productionConfig(badUrl, "sb_publishable_public"), null, String(badUrl));
  }
  for (const badKey of [undefined, "", "sb_publishable_", "sb_secret_abc", serviceJwt]) {
    assert.equal(productionConfig("https://abc-123.supabase.co", badKey), null, String(badKey));
  }
  const baseHeaders =
    "  Content-Security-Policy: default-src 'none'; connect-src 'self'; base-uri 'none'\n";
  assert.equal(applySupabaseCsp(baseHeaders, null), baseHeaders);
  const updated = applySupabaseCsp(baseHeaders, {
    url: "https://abc-123.supabase.co",
    key: "sb_publishable_public",
  });
  assert.equal(
    updated,
    "  Content-Security-Policy: default-src 'none'; connect-src 'self' https://abc-123.supabase.co; base-uri 'none'\n",
  );
  assert.throws(() =>
    applySupabaseCsp("connect-src *;", {
      url: "https://abc-123.supabase.co",
      key: "sb_publishable_public",
    }),
  );
});

test("inspection endpoints verify actor, preserve draft conflict codes and support PATCH", async () => {
  const body = {
    id: target,
    expectedVersion: 1,
    header: { driverId: null, mileageKm: null, additionalRemarks: "", attested: false },
    answers: [],
  };
  const save = mock("inspection-draft");
  assert.equal((await save.send(body)).status, 422);
  assert.equal(
    (await save.send({ ...body, actorId: actor }, bearer(), config.origins[0], "PATCH")).status,
    422,
  );
  assert.equal((await save.send(body, bearer(), config.origins[0], "PATCH")).status, 200);
  const last = save.calls.at(-1)!;
  assert.equal(last.path, "/rest/v1/rpc/save_draft");
  assert.deepEqual(last.body, { p_actor: actor, p_session: session, p_body: body });
  const create = mock("inspection-draft");
  assert.equal(
    (await create.send({ action: "create", clientDraftId: target, vehicleId: id() })).status,
    200,
  );
  assert.ok(create.calls.at(-1)?.path.endsWith("/create_draft"));
  for (const [code, status, expected] of [
    ["40001", 409, "DRAFT_CONFLICT"],
    ["P0408", 409, "ALREADY_INSPECTED"],
    ["P0423", 422, "EVIDENCE_INCOMPLETE"],
    ["42501", 403, "FORBIDDEN"],
    ["P0410", 409, "EXPIRED_DRAFT"],
  ] as const) {
    const endpoint = mock("submit-inspection", (c) =>
      c.path.endsWith("finalize_inspection")
        ? Response.json({ code, message: config.service }, { status: code === "42501" ? 403 : 500 })
        : undefined,
    );
    const response = await endpoint.send({ draftId: target, expectedVersion: 2 });
    assert.equal(response.status, status);
    const result = await response.json();
    assert.equal(result.error.code, expected);
    assert.ok(!JSON.stringify(result).includes(config.service));
  }
});

test("sign-in resolves Employee ID server-side without leaking emails and enforces rate limits", async () => {
  const ok = mock("sign-in", (c) => {
    if (c.path.endsWith("resolve_employee_login"))
      return Response.json({ email: "private@example.invalid" });
    if (c.path.includes("grant_type"))
      return Response.json({
        user: { id: actor },
        access_token: bearer(),
        refresh_token: "refresh-token-value",
      });
    return undefined;
  });
  const res = await ok.send({ employeeCode: "emp-001", password: "valid-password-123" }, "");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.userId, actor);
  assert.equal(body.refreshToken, "refresh-token-value");
  assert.ok(typeof body.accessToken === "string");
  assert.ok(!JSON.stringify(body).includes("private@example.invalid"));
  assert.equal(
    ok.calls.find((c) => c.path.endsWith("resolve_employee_login"))?.body.p_employee_code,
    "EMP-001",
  );

  // Unknown employee ID returns 401 INVALID_CREDENTIALS with no email leak.
  const unknown = mock("sign-in", (c) => {
    if (c.path.endsWith("resolve_employee_login")) return Response.json({ email: null });
    if (c.path.includes("grant_type")) return Response.json({ error: "invalid" }, { status: 400 });
    return undefined;
  });
  const unkRes = await unknown.send({ employeeCode: "EMP-999", password: "wrong" }, "");
  assert.equal(unkRes.status, 401);
  assert.equal((await unkRes.json()).error.code, "INVALID_CREDENTIALS");

  // Rate-limited lookup returns 429.
  const limited = mock("sign-in", (c) =>
    c.path.endsWith("resolve_employee_login")
      ? Response.json({ code: "P0429" }, { status: 500 })
      : undefined,
  );
  assert.equal((await limited.send({ employeeCode: "EMP-001", password: "x" }, "")).status, 429);

  // Disallowed origin is rejected.
  assert.equal(
    (await ok.send({ employeeCode: "EMP-001", password: "x" }, "", "https://evil.invalid")).status,
    403,
  );
});

test("admin-users supports Employee ID only, Email only, and both while rejecting invalid inputs", async () => {
  // Employee ID only provisions synthetic @auth.seascape.invalid Auth email.
  const codeOnly = mock("admin-users");
  const r1 = await codeOnly.send({
    action: "create",
    idempotencyKey: id(),
    employeeCode: "emp-010",
    email: null,
    displayName: "Field Sup",
    role: "supervisor",
    scope: [],
  });
  assert.equal(r1.status, 200);
  const authCall = codeOnly.calls.find((c) => c.path === "/auth/v1/admin/users");
  assert.match(String(authCall?.body.email), /^emp\..+@auth\.seascape\.invalid$/);
  const scopeCall = codeOnly.calls.find((c) => c.path.endsWith("admin_change_scope"));
  assert.ok(scopeCall);
  assert.equal((scopeCall.body.p_body as Record<string, unknown>).employeeCode, "EMP-010");

  // Both Email and Employee ID.
  const both = mock("admin-users");
  const r2 = await both.send({
    action: "create",
    idempotencyKey: id(),
    employeeCode: "emp-011",
    email: "sup11@example.invalid",
    displayName: "Both Sup",
    role: "supervisor",
    scope: [],
  });
  assert.equal(r2.status, 200);
  assert.equal(
    both.calls.find((c) => c.path === "/auth/v1/admin/users")?.body.email,
    "sup11@example.invalid",
  );

  // Neither email nor employeeCode rejected; reserved domain rejected.
  assert.equal(
    accounts.safeParse({
      action: "create",
      idempotencyKey: id(),
      displayName: "Nobody",
      role: "supervisor",
      scope: [],
      email: null,
      employeeCode: null,
    }).success,
    false,
  );
  assert.equal(
    accounts.safeParse({
      action: "create",
      idempotencyKey: id(),
      displayName: "Spoof",
      role: "supervisor",
      scope: [],
      email: "x@auth.seascape.invalid",
    }).success,
    false,
  );
});
