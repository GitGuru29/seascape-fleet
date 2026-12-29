import assert from "node:assert/strict";
import { randomUUID as id } from "node:crypto";
import { remoteReporting } from "../../src/features/reporting/api.ts";

// Live local HTTP verification for T23, T24, T25 and T35 using individual sessions.
export async function checkReporting({
  request,
  admin,
  senior,
  junior,
  sup,
  siteA,
  siteB,
  validFrom,
}) {
  function client(role, token) {
    return remoteReporting(async (path, body, method) => {
      const r = await request(path, { token, body, method });
      if (r.status !== 200) throw new Error("HTTP " + r.status);
      if (typeof r.data === "string") {
        return {
          csv: r.data,
          rowCount: Number(r.headers?.get("x-report-row-count") ?? "0"),
          truncated: r.headers?.get("x-report-truncated") === "true",
          scheduleConfigured: r.headers?.get("x-report-schedule-configured") === "true",
          expected: Number(r.headers?.get("x-report-expected") ?? "0"),
          completed: Number(r.headers?.get("x-report-completed") ?? "0"),
          missing: Number(r.headers?.get("x-report-missing") ?? "0"),
        };
      }
      return r.data;
    }, role);
  }
  const exec = client("senior", senior.token);
  const scoped = client("junior", junior.token);
  const operator = client("supervisor", sup.token);
  const owner = client("admin", admin);

  await assert.rejects(operator.overview({ dateFrom: validFrom, dateTo: validFrom }), /HTTP 403/);
  await assert.rejects(
    scoped.overview({ dateFrom: validFrom, dateTo: validFrom, siteId: siteB.id }),
    /HTTP 403/,
  );
  const unconfigured = await exec.overview({ dateFrom: validFrom, dateTo: validFrom });
  assert.equal(unconfigured.scheduleConfigured, false);

  await exec.captureSchedule({
    scheduleDate: validFrom,
    siteId: siteA.id,
    dayType: "operating",
    note: null,
    expectedVersion: null,
    exemptions: [],
    idempotencyKey: id(),
  });
  await exec.captureSchedule({
    scheduleDate: validFrom,
    siteId: siteB.id,
    dayType: "holiday",
    note: "Fixture holiday",
    expectedVersion: null,
    exemptions: [],
    idempotencyKey: id(),
  });
  const configured = await exec.overview({ dateFrom: validFrom, dateTo: validFrom });
  assert.equal(configured.scheduleConfigured, true);
  assert.ok(configured.submitted >= 1);

  await assert.rejects(
    scoped.exportCsv({ dateFrom: validFrom, dateTo: validFrom, siteId: siteB.id }),
    /HTTP 403/,
  );
  const csv = await scoped.exportCsv({ dateFrom: validFrom, dateTo: validFrom });
  assert.ok(csv.rowCount >= 1);
  assert.match(csv.csv, /^"Reference","Inspection Date"/);

  await assert.rejects(exec.audit({ page: 0 }), /HTTP 403/);
  const audit = await owner.audit({ action: "report.", page: 0 });
  assert.ok(audit.entries.some((e) => e.action === "report.export"));

  await assert.rejects(scoped.health(), /HTTP 403/);
  const seniorHealth = await exec.health();
  assert.equal(seniorHealth.canRetry, false);
  assert.equal(seniorHealth.jobs.length, 0);
  const adminHealth = await owner.health();
  assert.equal(adminHealth.canRetry, true);
  await assert.rejects(exec.requeue(id(), id()), /HTTP 403/);
}
