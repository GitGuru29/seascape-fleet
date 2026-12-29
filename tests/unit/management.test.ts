import { test } from "node:test";
import assert from "node:assert/strict";
import {
  changeDemo,
  sampleDirectory,
  supervisorFleet,
} from "../../src/features/administration/demo.ts";
import { colomboDay } from "../../src/lib/dates.ts";
import { canManage, effective } from "../../src/features/administration/records.ts";
const today = colomboDay(new Date());
const base = { idempotencyKey: crypto.randomUUID(), action: "create" } as const;
const dates = { active: true, activeFrom: today, activeUntil: null };
const data = sampleDirectory();
const [admin, senior, junior, supervisor] = data.profiles;
const siteId = data.sites[0]!.id;
test("only administrators can manage accounts and fleet records", () => {
  for (const role of ["admin", "senior", "supervisor", "junior"] as const) {
    assert.equal(canManage(role, "vehicles"), role === "admin");
    assert.equal(canManage(role, "sites"), role === "admin");
    assert.equal(canManage(role, "drivers"), role === "admin");
    assert.equal(canManage(role, "assignments"), role === "admin");
    assert.equal(canManage(role, "profiles"), role === "admin");
  }
  assert.throws(
    () => changeDemo(data, senior!, { ...base, entity: "sites", data: { name: "New", ...dates } }),
    /Access denied/,
  );
  assert.throws(
    () => changeDemo(data, junior!, { ...base, entity: "sites", data: { name: "New", ...dates } }),
    /Access denied/,
  );
  assert.throws(
    () =>
      changeDemo(data, admin!, {
        action: "disable",
        userId: admin!.id,
        version: 1,
        idempotencyKey: crypto.randomUUID(),
      }),
    /cannot be changed/,
  );
});
test("admin creates and updates sites, vehicles, equipment and drivers with version protection", () => {
  const added = changeDemo(data, admin!, {
    ...base,
    entity: "sites",
    data: { name: "Second site", ...dates },
  });
  const site = added.sites.at(-1)!;
  const edit = {
    action: "update",
    entity: "sites",
    id: site.id,
    version: 1,
    idempotencyKey: crypto.randomUUID(),
    data: { name: "New site", ...dates },
  } as const;
  const moved = changeDemo(added, admin!, edit);
  assert.equal(moved.sites.at(-1)?.name, "New site");
  const renamed = changeDemo(data, admin!, { ...edit, id: siteId });
  assert.equal(supervisorFleet(renamed)[0]?.site, "New site");
  assert.throws(() => changeDemo(moved, admin!, edit), /changed/);
  const vehicle = changeDemo(moved, admin!, {
    ...base,
    entity: "vehicles",
    data: {
      siteId: site.id,
      registration: "TEST-007",
      fleetCode: "TEST-T-01",
      yearOfManufacture: 2024,
      assetType: "tipper",
      identifierStatus: "verified",
      ...dates,
    },
  });
  const forklift = changeDemo(vehicle, admin!, {
    ...base,
    entity: "vehicles",
    data: {
      siteId: site.id,
      registration: null,
      fleetCode: "TEST-F-01",
      serialNo: "SER-9001",
      yearOfManufacture: 2025,
      assetType: "forklift",
      identifierStatus: "serial_only",
      ...dates,
    },
  });
  assert.equal(forklift.vehicles.at(-1)?.category, "equipment");
  assert.equal(supervisorFleet(forklift).length, 6);
  assert.throws(
    () =>
      changeDemo(forklift, admin!, {
        ...base,
        entity: "vehicles",
        data: {
          siteId: site.id,
          registration: "TEST-008",
          fleetCode: "TEST-F-01",
          assetType: "truck",
          identifierStatus: "verified",
          ...dates,
        },
      }),
    /Fleet code already exists/,
  );
  const addedDriver = changeDemo(forklift, admin!, {
    ...base,
    entity: "drivers",
    data: { siteId: site.id, displayName: "Test driver", employeeCode: "TEST-D", ...dates },
  });
  assert.equal(addedDriver.drivers.length, 4);
  assert.equal(data.sites.length, 1);
});
test("effective assignments reject overlaps and retain cancelled records", () => {
  const a = data.assignments[0]!;
  const assign = {
    ...base,
    entity: "assignments",
    data: {
      vehicleId: a.vehicle_id,
      supervisorId: supervisor!.id,
      validFrom: today,
      validUntil: null,
    },
  } as const;
  assert.throws(() => changeDemo(data, admin!, assign), /already has/);
  const cancelled = changeDemo(data, admin!, {
    ...base,
    action: "cancel",
    entity: "assignments",
    id: a.id,
    version: 1,
  });
  assert.equal(supervisorFleet(cancelled).length, 5);
  assert.equal(effective(cancelled.assignments[0]!, today), "Cancelled");
  const replaced = changeDemo(cancelled, admin!, assign);
  assert.equal(replaced.assignments.length, 7);
  assert.equal(supervisorFleet(replaced).length, 6);
  assert.throws(
    () =>
      changeDemo(replaced, admin!, {
        ...assign,
        data: { ...assign.data, validFrom: "2000-01-01" },
      }),
    /Backdating/,
  );
});
test("revoking a site, resetting an account or disabling it removes the demo vehicle scope", () => {
  const inactive = changeDemo(data, admin!, {
    ...base,
    action: "update",
    entity: "sites",
    id: siteId,
    version: 1,
    data: { name: "Depot", ...dates, active: false },
  });
  assert.equal(supervisorFleet(inactive).length, 0);
  for (const action of ["reset", "disable"] as const) {
    const blocked = changeDemo(data, admin!, {
      ...base,
      action,
      userId: supervisor!.id,
      version: 1,
    });
    assert.equal(supervisorFleet(blocked).length, 0);
  }
});
test("demo accounts accept synthetic addresses only, enforce junior site membership and retain no credential", () => {
  const account = {
    ...base,
    displayName: "Test junior",
    email: "user@example.invalid",
    role: "junior",
    scope: [siteId],
  } as const;
  const created = changeDemo(data, admin!, { ...account, scope: [siteId] });
  assert.equal(created.profiles.at(-1)?.site_memberships[0]?.site_id, siteId);
  assert.equal(created.profiles.at(-1)?.must_change_password, true);
  assert.ok(!JSON.stringify(created).includes(account.email));
  assert.throws(
    () => changeDemo(data, admin!, { ...account, scope: [crypto.randomUUID()] }),
    /active sites/,
  );

  const codeOnly = changeDemo(data, admin!, {
    idempotencyKey: crypto.randomUUID(),
    action: "create",
    displayName: "Code only supervisor",
    email: null,
    employeeCode: "DEMO-SUP-99",
    role: "supervisor",
    scope: [],
  });
  assert.equal(codeOnly.profiles.at(-1)?.employee_code, "DEMO-SUP-99");
  assert.throws(
    () =>
      changeDemo(codeOnly, admin!, {
        idempotencyKey: crypto.randomUUID(),
        action: "create",
        displayName: "Duplicate code",
        email: "dup@example.invalid",
        employeeCode: "DEMO-SUP-99",
        role: "supervisor",
        scope: [],
      }),
    /Employee ID is in use/,
  );
  const updated = changeDemo(codeOnly, admin!, {
    idempotencyKey: crypto.randomUUID(),
    action: "change-role",
    userId: codeOnly.profiles.at(-1)!.id,
    version: 1,
    role: "supervisor",
    scope: [],
    employeeCode: "DEMO-SUP-98",
  });
  assert.equal(updated.profiles.at(-1)?.employee_code, "DEMO-SUP-98");
});
