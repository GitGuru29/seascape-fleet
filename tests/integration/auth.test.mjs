import { checkInspections } from "./inspections.mjs";
import { checkReporting } from "./reporting.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID as id } from "node:crypto";
import { localStack } from "../../scripts/local-fixture.mjs";

// A clean local reset is required. No service role is used for a permission assertion.
test(
  "Local Auth, scoped REST, inspection races and credential lifecycle",
  { timeout: 120000 },
  async () => {
    const { request, firstAdmin } = localStack();
    const run = id().slice(0, 8);
    const email = (label) => label + "-" + run + "@example.invalid";
    const secret = () => id() + "aB!";
    const login = async (address, password) => {
      const res = await request("/auth/v1/token?grant_type=password", {
        body: { email: address, password },
      });
      assert.equal(res.status, 200, "individual login");
      return res.data.access_token;
    };
    const edge = (name, token, body) => request("/functions/v1/" + name, { token, body });
    const read = async (path, token) => {
      const r = await request("/rest/v1/" + path, { token });
      assert.equal(r.status, 200, path);
      return r.data;
    };
    const success = async (res) => {
      assert.equal(res.status, 200, "expected successful function");
      return res.data;
    };
    const adminEmail = email("admin");
    const temporary = secret();
    const adminId = await firstAdmin(adminEmail, temporary);
    assert.ok(
      (await request("/auth/v1/signup", { body: { email: email("blocked"), password: secret() } }))
        .status >= 400,
    );
    assert.ok(
      (
        await request("/auth/v1/token?grant_type=password", {
          body: { email: adminEmail, password: secret() },
        })
      ).status >= 400,
    );
    const change = async (address, temporaryPassword) => {
      const token = await login(address, temporaryPassword);
      assert.equal((await read("vehicles?select=id", token)).length, 0);
      const newPassword = secret();
      await success(await edge("change-password", token, { temporaryPassword, newPassword }));
      return await login(address, newPassword);
    };
    const admin = await change(adminEmail, temporary);
    assert.ok(
      (
        await request("/rest/v1/profiles?id=eq." + adminId, {
          method: "PATCH",
          token: admin,
          body: { role: "junior" },
        })
      ).status >= 400,
    );
    const create = async (entity, data) =>
      success(
        await edge("fleet-mutate", admin, { action: "create", idempotencyKey: id(), entity, data }),
      );
    const dates = { active: true, activeFrom: "2020-01-01", activeUntil: null };
    const siteA = await create("sites", { ...dates, name: "Fixture A " + run });
    const siteB = await create("sites", { ...dates, name: "Fixture B " + run });
    const vehicleA = await create("vehicles", {
      ...dates,
      registration: "TEST-A-" + run,
      siteId: siteA.id,
    });
    const vehicleB = await create("vehicles", {
      ...dates,
      registration: "TEST-B-" + run,
      siteId: siteB.id,
    });
    const account = async (role, scope = []) => {
      const address = email(role);
      const requestBody = {
        idempotencyKey: id(),
        action: "create",
        email: address,
        displayName: "Test " + role,
        role,
        scope,
      };
      const created = await success(await edge("admin-users", admin, requestBody));
      const replay = await edge("admin-users", admin, requestBody);
      assert.equal(replay.status, 409);
      assert.ok(!replay.data?.temporaryPassword);
      return { userId: created.id, token: await change(address, created.temporaryPassword) };
    };
    const sup = await account("supervisor");
    const junior = await account("junior", [siteA.id]);
    const senior = await account("senior");
    const validFrom = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Colombo" }).format(
      new Date(),
    );
    await create("assignments", {
      supervisorId: sup.userId,
      vehicleId: vehicleA.id,
      validFrom,
      validUntil: null,
    });
    assert.equal((await read("vehicles?select=id&id=eq." + vehicleA.id, sup.token)).length, 1);
    for (const token of [sup.token, junior.token])
      assert.equal((await read("vehicles?select=id&id=eq." + vehicleB.id, token)).length, 0);
    assert.equal((await read("vehicles?select=id&id=eq." + vehicleB.id, senior.token)).length, 1);
    assert.equal(
      (
        await edge("fleet-mutate", sup.token, {
          action: "create",
          entity: "sites",
          data: { ...dates, name: "Forbidden" },
          idempotencyKey: id(),
        })
      ).status,
      403,
    );
    assert.ok(
      (await request("/rest/v1/inspection_photos?select=id", { token: junior.token })).status >=
        400,
    );
    assert.equal(
      (
        await edge("fleet-mutate", senior.token, {
          action: "create",
          entity: "sites",
          data: { ...dates, name: "Blocked senior site" },
          idempotencyKey: id(),
        })
      ).status,
      403,
    );
    const forklift = await create("vehicles", {
      ...dates,
      siteId: siteA.id,
      registration: null,
      fleetCode: "FLT-" + run.toUpperCase(),
      serialNo: "SER-" + run.toUpperCase(),
      yearOfManufacture: 2025,
      assetType: "forklift",
      identifierStatus: "serial_only",
    });
    assert.ok(forklift.id);
    assert.equal(
      (
        await edge("admin-users", senior.token, {
          action: "disable",
          userId: adminId,
          version: 1,
          idempotencyKey: id(),
        })
      ).status,
      403,
    );
    const assignment = await checkInspections({
      request,
      create,
      vehicleA,
      vehicleB,
      siteA,
      validFrom,
      sup,
      junior,
      senior,
      run,
    });
    await checkReporting({ request, admin, senior, junior, sup, siteA, siteB, validFrom });
    await success(
      await edge("fleet-mutate", admin, {
        entity: "assignments",
        action: "cancel",
        id: assignment.id,
        version: assignment.version,
        idempotencyKey: id(),
      }),
    );
    const manage = async (action) => {
      const [p] = await read("profiles?select=version&id=eq." + sup.userId, admin);
      return success(
        await edge("admin-users", admin, {
          action,
          userId: sup.userId,
          version: p.version,
          idempotencyKey: id(),
        }),
      );
    };
    const reset = await manage("reset");
    assert.equal((await read("vehicles?select=id", sup.token)).length, 0);
    const renewed = await change(email("supervisor"), reset.temporaryPassword);
    assert.equal((await read("vehicles?select=id", renewed)).length, 1);
    await manage("disable");
    assert.equal((await read("vehicles?select=id", renewed)).length, 0);
  },
);
