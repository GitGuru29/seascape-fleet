import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID as id } from "node:crypto";
import { sanitizeMetadata } from "../../supabase/functions/_shared/audit.ts";
import {
  auditQuery,
  buildReportCsv,
  csvCell,
  dateSpanDays,
  reportRequest,
  scheduleCapture,
  storageAlertLevel,
} from "../../supabase/functions/_shared/reporting.ts";
import { handler } from "../../supabase/functions/_shared/handler.ts";
import { sampleDirectory } from "../../src/features/administration/demo.ts";
import { sampleInspections, sampleStore } from "../../src/features/inspections/demo.ts";
import { createReportingStore, sampleReporting } from "../../src/features/reporting/demo.ts";
import { colomboDay } from "../../src/lib/dates.ts";

const actor = id();
const session = id();
const siteA = id();
const siteB = id();
const config = {
  url: "http://127.0.0.1:54321",
  anon: id(),
  service: id(),
  origins: ["http://127.0.0.1:5173"],
};
const bearer = () => [id(), btoa(JSON.stringify({ session_id: session })), id()].join(".");

function mock(operation, respond) {
  const calls = [];
  const route = handler(operation, config, async (url, init) => {
    const path = url.slice(config.url.length);
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, body, method: init.method ?? "GET" });
    const supplied = respond?.({ path, body, method: init.method ?? "GET" });
    if (supplied) return supplied;
    if (path === "/auth/v1/user")
      return Response.json({ id: actor, email: "test@example.invalid" });
    return Response.json({});
  });
  return {
    calls,
    send: (pathSuffix = "", options = {}) =>
      route(
        new Request(config.url + "/functions/v1/" + operation + pathSuffix, {
          method: options.method ?? "GET",
          headers: {
            origin: config.origins[0],
            Authorization: options.token === "" ? "" : "Bearer " + (options.token ?? bearer()),
            ...(options.body ? { "content-type": "application/json" } : {}),
          },
          ...(options.body ? { body: JSON.stringify(options.body) } : {}),
        }),
      ),
  };
}

test("T24 csvCell and buildReportCsv neutralize spreadsheet formula injection", () => {
  const payloads = [
    ["=1+1", `"'=1+1"`],
    ["+cmd|calc", `"'+cmd|calc"`],
    ["-2+3", `"'-2+3"`],
    ["@SUM(A1:A2)", `"'@SUM(A1:A2)"`],
    ["\t=1+1", `"'\t=1+1"`],
    ["\r=1+1", `"'\r=1+1"`],
    ["\n=1+1", `"'\n=1+1"`],
    ['   =HYPERLINK("x")', `"'   =HYPERLINK(""x"")"`],
    ["\uFEFF+1", `"'\uFEFF+1"`],
    ["\u200B@foo", `"'\u200B@foo"`],
    ["\u00A0-1", `"'\u00A0-1"`],
    [-5, `"'-5"`],
    [0, "0"],
    [1234, "1234"],
    [true, '"Yes"'],
    [false, '"No"'],
    [null, '""'],
    ['Safe "quoted", line1\nline2', '"Safe ""quoted"", line1\nline2"'],
  ];
  for (const [input, expected] of payloads) {
    assert.equal(csvCell(input), expected, String(input));
  }
  const csv = buildReportCsv([
    {
      reference: "INS-20261229-1",
      inspectionDate: "2026-12-29",
      submittedAt: "2026-12-29T03:00:00Z",
      registration: "DEMO-001",
      site: "Site A",
      supervisor: "Sup 1",
      driver: "=Driver",
      mileageKm: 100,
      template: "demo-road v1",
      status: "Defects recorded",
      defectCount: 1,
      openDefectCount: 1,
      correctionCount: 0,
      syncStatus: "synced",
      attested: true,
      additionalRemarks: "  +bad",
    },
  ]);
  assert.match(csv, /^"Reference","Inspection Date"/);
  assert.match(csv, /"'=Driver"/);
  assert.match(csv, /"'  \+bad"/);
  assert.ok(csv.endsWith("\r\n"));
});

test("T23 date range validation and schedule snapshot schemas enforce bounds", () => {
  assert.equal(dateSpanDays("2026-01-01", "2026-01-01"), 1);
  assert.equal(dateSpanDays("2026-01-01", "2026-04-03"), 93);
  assert.equal(dateSpanDays("2026-01-01", "2026-04-04"), 94);
  assert.equal(
    reportRequest.safeParse({ dateFrom: "2026-01-01", dateTo: "2026-04-03" }).success,
    true,
  );
  assert.equal(
    reportRequest.safeParse({ dateFrom: "2026-01-01", dateTo: "2026-04-04" }).success,
    false,
  );
  assert.equal(
    reportRequest.safeParse({ dateFrom: "2026-04-04", dateTo: "2026-01-01" }).success,
    false,
  );
  assert.equal(
    scheduleCapture.safeParse({
      scheduleDate: "2026-12-29",
      siteId: siteA,
      dayType: "holiday",
      note: "",
      exemptions: [],
      idempotencyKey: id(),
    }).success,
    false,
  );
  assert.equal(
    scheduleCapture.safeParse({
      scheduleDate: "2026-12-29",
      siteId: siteA,
      dayType: "operating",
      note: null,
      exemptions: [
        { vehicleId: siteB, reason: "Service" },
        { vehicleId: siteB, reason: "Duplicate" },
      ],
      idempotencyKey: id(),
    }).success,
    false,
  );
  assert.equal(auditQuery.safeParse({ action: "report.export;DROP" }).success, false);
  assert.equal(auditQuery.safeParse({ action: "report.export" }).success, true);
});

test("T23 demo reporting tracks unconfigured, operating, exemption and holiday states honestly", async () => {
  const data = sampleDirectory();
  data.sites.push({
    id: siteB,
    name: "Second depot",
    active: true,
    version: 1,
    active_from: colomboDay(new Date()),
    active_until: null,
  });
  const store = sampleStore(data);
  const rStore = createReportingStore(data);
  const senior = sampleReporting(data, store.records, store.media, rStore, "senior");
  const junior = sampleReporting(data, store.records, store.media, rStore, "junior");
  const supervisor = sampleReporting(data, store.records, store.media, rStore, "supervisor");
  const today = colomboDay(new Date());

  await assert.rejects(supervisor.overview({ dateFrom: today, dateTo: today }), /Executive/);
  await assert.rejects(
    junior.overview({ dateFrom: today, dateTo: today, siteId: siteB }),
    /Access denied/,
  );

  const initial = await senior.overview({ dateFrom: today, dateTo: today });
  assert.equal(initial.scheduleConfigured, false);
  assert.equal(initial.expected, 0);
  assert.ok(initial.submitted >= 1);

  const siteAId = data.sites[0].id;
  const v0 = data.vehicles[0].id;
  await senior.captureSchedule({
    scheduleDate: today,
    siteId: siteAId,
    dayType: "operating",
    note: null,
    expectedVersion: null,
    exemptions: [{ vehicleId: v0, reason: "Scheduled service" }],
    idempotencyKey: id(),
  });
  await senior.captureSchedule({
    scheduleDate: today,
    siteId: siteB,
    dayType: "holiday",
    note: "Closed for holiday",
    expectedVersion: null,
    exemptions: [],
    idempotencyKey: id(),
  });

  const after = await senior.overview({ dateFrom: today, dateTo: today });
  assert.equal(after.scheduleConfigured, true);
  assert.equal(after.exempt, 1);
  assert.equal(after.expected, data.vehicles.length - 1);
  assert.ok(after.completed >= 1);
  assert.equal(after.missing, after.expected - after.completed);

  await assert.rejects(
    senior.captureSchedule({
      scheduleDate: "2020-01-01",
      siteId: siteAId,
      dayType: "holiday",
      note: "Past",
      expectedVersion: null,
      exemptions: [],
      idempotencyKey: id(),
    }),
    /Backdated/,
  );

  const exported = await junior.exportCsv({ dateFrom: today, dateTo: today });
  assert.ok(exported.rowCount >= 1);
  assert.equal(exported.truncated, false);
  const admin = sampleReporting(data, store.records, store.media, rStore, "admin");
  const audit = await admin.audit({ action: "report.", page: 0 });
  assert.equal(audit.entries.length, 1);
  assert.equal(audit.entries[0].action, "report.export");
  assert.equal(sampleInspections(data, store, "supervisor").api.demo, true);
});

test("T25 sanitizeMetadata redacts secrets, emails, tokens and oversized nesting", () => {
  const sanitized = sanitizeMetadata({
    ok: "visible",
    password: "hidden",
    nested: {
      refresh_token: "abc",
      drive_file_id: "123",
      spreadsheetId: "sheet-1",
      email: "user@example.invalid",
      safe: 42,
    },
    tokenLeak: "sb_secret_xyz",
    jwtLeak: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc",
    emailInText: "contact operator@example.invalid",
    deep: { a: { b: { c: { d: { e: "too-deep" } } } } },
  });
  const text = JSON.stringify(sanitized);
  assert.ok(!text.includes("hidden"));
  assert.ok(!text.includes("sheet-1"));
  assert.ok(!text.includes("example.invalid"));
  assert.ok(!text.includes("sb_secret_"));
  assert.ok(!text.includes("eyJhbGciOiJIUzI1NiI"));
  assert.ok(text.includes("visible"));
  assert.ok(text.includes("42"));
  assert.ok(text.includes("[truncated]"));
});

test("T24/T25/T35 Edge handlers enforce methods, sanitize CSV/audit and compute alert levels", async () => {
  assert.deepEqual(storageAlertLevel(100, 1000), { percent: 10, level: "normal" });
  assert.deepEqual(storageAlertLevel(700, 1000), { percent: 70, level: "warning_70" });
  assert.deepEqual(storageAlertLevel(850, 1000), { percent: 85, level: "high_85" });
  assert.deepEqual(storageAlertLevel(950, 1000), { percent: 95, level: "critical_95" });

  const csvEndpoint = mock("report-export", (c) =>
    c.path.endsWith("/report_export")
      ? Response.json({
          rowCount: 1,
          truncated: false,
          summary: { scheduleConfigured: false, expected: 0, completed: 0, missing: 0 },
          rows: [
            {
              reference: "INS-1",
              inspectionDate: "2026-12-29",
              submittedAt: "2026-12-29T00:00:00Z",
              registration: "TEST-1",
              site: "Site A",
              supervisor: "Sup",
              driver: "Drv",
              mileageKm: 50,
              template: "demo-road v1",
              status: "No defects recorded",
              defectCount: 0,
              openDefectCount: 0,
              correctionCount: 0,
              syncStatus: "synced",
              attested: true,
              additionalRemarks: "=1+1",
            },
          ],
        })
      : undefined,
  );
  assert.equal((await csvEndpoint.send("", { method: "GET" })).status, 405);
  assert.equal(
    (
      await csvEndpoint.send("", {
        method: "POST",
        body: { dateFrom: "2026-01-01", dateTo: "2026-12-31" },
      })
    ).status,
    422,
  );
  const csvRes = await csvEndpoint.send("", {
    method: "POST",
    body: { dateFrom: "2026-12-29", dateTo: "2026-12-29" },
  });
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get("Content-Type"), /^text\/csv/);
  assert.equal(csvRes.headers.get("Cache-Control"), "private, no-store");
  assert.equal(csvRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(csvRes.headers.get("X-Report-Row-Count"), "1");
  assert.match(await csvRes.text(), /"'=1\+1"/);

  const auditEndpoint = mock("audit-log", (c) =>
    c.path.endsWith("/audit_feed")
      ? Response.json({
          page: 0,
          hasNext: false,
          entries: [{ id: 1, action: "test", metadata: { secretKey: "leaked", ok: true } }],
        })
      : undefined,
  );
  assert.equal((await auditEndpoint.send("", { method: "POST", body: {} })).status, 405);
  const auditRes = await auditEndpoint.send("?page=0");
  assert.equal(auditRes.status, 200);
  const auditBody = await auditRes.text();
  assert.ok(!auditBody.includes("leaked"));
  assert.ok(auditBody.includes("[redacted]"));

  const healthGet = mock("integration-health", (c) =>
    c.path.endsWith("/integration_health_read")
      ? Response.json({
          mode: "mock",
          canRetry: false,
          storage: { dbBytes: 400, dbQuotaBytes: 500, photoBytes: 0, driveQuotaBytes: 1000 },
        })
      : undefined,
  );
  const healthRes = await healthGet.send();
  assert.equal(healthRes.status, 200);
  const healthData = await healthRes.json();
  assert.equal(healthData.storage.dbAlert.level, "warning_70");
  assert.equal(healthData.storage.driveAlert.level, "normal");

  const requeueDenied = mock("integration-health", (c) =>
    c.path.endsWith("/requeue_sync_job")
      ? Response.json({ code: "42501", message: config.service }, { status: 403 })
      : undefined,
  );
  const badRequeue = await requeueDenied.send("", {
    method: "POST",
    body: { action: "requeue", jobId: id(), idempotencyKey: id() },
  });
  assert.equal(badRequeue.status, 403);
  assert.ok(!(await badRequeue.text()).includes(config.service));
  assert.equal(
    (await requeueDenied.send("", { method: "POST", body: { action: "other" } })).status,
    422,
  );
});
