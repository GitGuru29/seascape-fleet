import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID as id } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, symlink, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { build } from "vite";
import { createManifest, verifyManifest } from "../../scripts/backup/manifest.mjs";
import { estimateCapacity, percentile } from "../../scripts/hardening/capacity-report.mjs";
import { sampleDirectory } from "../../src/features/administration/demo.ts";
import { sampleInspections, sampleStore } from "../../src/features/inspections/demo.ts";
import { handler } from "../../supabase/functions/_shared/handler.ts";
import { sanitizeMetadata } from "../../supabase/functions/_shared/audit.ts";
import { buildReportCsv } from "../../supabase/functions/_shared/reporting.ts";

const config = {
  url: "http://127.0.0.1:54321",
  anon: id(),
  service: id(),
  origins: ["http://127.0.0.1:5173"],
};
const bearer = () => [id(), btoa(JSON.stringify({ session_id: id() })), id()].join(".");

test("T26 Sinhala Unicode labels and remarks survive CSV, audit sanitization and SSR rendering", async () => {
  const sinhala = "ටයර් තත්ත්වය පරීක්ෂා කළා";
  const formulaSinhala = "=ටයර්";
  const csv = buildReportCsv([
    {
      reference: "INS-SI-1",
      inspectionDate: "2026-12-29",
      submittedAt: "2026-12-29T04:00:00Z",
      registration: "DEMO-001",
      site: "Colombo",
      supervisor: "Sup",
      driver: "Driver",
      mileageKm: 100,
      template: "demo-road v1",
      status: "Defects recorded",
      defectCount: 1,
      openDefectCount: 1,
      correctionCount: 0,
      syncStatus: "synced",
      attested: true,
      additionalRemarks: formulaSinhala,
    },
  ]);
  assert.match(csv, /"'=ටයර්"/);
  assert.deepEqual(sanitizeMetadata({ note: sinhala }), { note: sinhala });

  await build({
    build: { ssr: "src/features/inspections/Detail.tsx", outDir: "test-results/detail-si" },
    logLevel: "error",
  });
  const { Detail } = await import("../../test-results/detail-si/Detail.js");
  const data = sampleDirectory();
  const store = sampleStore(data);
  const { api } = sampleInspections(data, store, "senior");
  const record = store.records.find((r) => r.state === "submitted");
  record.template.items[0].labelSi = "ටයර්";
  record.additionalRemarks = sinhala;
  const router = createMemoryRouter([
    { path: "/", element: createElement(Detail, { api, record, reload: () => {} }) },
  ]);
  const client = new QueryClient();
  try {
    const html = renderToStaticMarkup(
      createElement(QueryClientProvider, { client }, createElement(RouterProvider, { router })),
    );
    assert.ok(html.includes('lang="si">ටයර්<'));
    assert.ok(html.includes(sinhala));
  } finally {
    router.dispose();
    client.clear();
  }
});

test("T27 capacity estimator matches Section 14 scenarios and computes percentiles accurately", () => {
  const s30 = estimateCapacity({
    vehiclesPerDay: 30,
    photosPerInspection: 1,
    avgPhotoBytes: 150_000,
  });
  const s50 = estimateCapacity({
    vehiclesPerDay: 50,
    photosPerInspection: 2,
    avgPhotoBytes: 200_000,
  });
  const s100 = estimateCapacity({
    vehiclesPerDay: 100,
    photosPerInspection: 3,
    avgPhotoBytes: 250_000,
  });
  assert.equal(s30.annual.photoBytes30d, 135_000_000);
  assert.equal(s50.annual.photoBytes30d, 600_000_000);
  assert.equal(s100.annual.photoBytes30d, 2_250_000_000);
  assert.equal(s30.annual.photoBytes365d, 1_642_500_000);
  assert.equal(s50.annual.photoBytes365d, 7_300_000_000);
  assert.equal(s100.annual.photoBytes365d, 27_375_000_000);
  assert.equal(s100.annual.driveAlert365d.level, "critical_95");
  assert.equal(percentile([10, 50, 20, 40, 30], 50), 30);
  assert.equal(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 95), 100);
  assert.equal(percentile([], 95), 0);
});

test("T28 network loss during save, submit, upload or export never reports false success", async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  await build({
    build: { ssr: "src/features/auth/api.ts", outDir: "test-results/api-resilience" },
    logLevel: "error",
  });
  const { apiFor } = await import("../../test-results/api-resilience/api.js");
  const userId = id();
  const auth = {
    session: async () => ({ userId, token: bearer() }),
    login: async () => ({ userId, token: bearer() }),
    signOut: async () => {},
    onExpiry: () => () => {},
  };
  const client = apiFor(config, auth, userId, () => {});
  const inspections = client.inspections("supervisor");
  const reporting = client.reporting("senior");
  await assert.rejects(
    inspections.save({
      id: id(),
      expectedVersion: 1,
      header: { driverId: null, mileageKm: null, additionalRemarks: "", attested: false },
      answers: [],
    }),
    /Connection interrupted/,
  );
  await assert.rejects(inspections.submit(id(), 1), /Connection interrupted/);
  await assert.rejects(
    inspections.evidence.upload(id(), id(), null, new Blob(["img"], { type: "image/jpeg" })),
    /Connection interrupted/,
  );
  await assert.rejects(
    reporting.exportCsv({ dateFrom: "2026-12-29", dateTo: "2026-12-29" }),
    /Connection interrupted/,
  );
});

test("T29/T33 evidence manifest creates and verifies SHA-256 checksums and flags tampering", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "seascape-manifest-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "2026"));
  await writeFile(join(root, "2026", "photo-a.jpg"), Buffer.from("synthetic-a"));
  await writeFile(join(root, "2026", "photo-b.jpg"), Buffer.from("synthetic-b"));

  const manifest = await createManifest(root);
  assert.equal(manifest.fileCount, 2);
  assert.equal(manifest.totalBytes, 22);
  assert.equal((await verifyManifest(root, manifest)).ok, true);

  // Tamper one byte, delete one file, add an unexpected file.
  await writeFile(join(root, "2026", "photo-a.jpg"), Buffer.from("synthetic-X"));
  await rm(join(root, "2026", "photo-b.jpg"));
  await writeFile(join(root, "extra.jpg"), Buffer.from("unexpected"));
  const bad = await verifyManifest(root, manifest);
  assert.equal(bad.ok, false);
  assert.equal(bad.mismatched.length, 1);
  assert.deepEqual(bad.missing, ["2026/photo-b.jpg"]);
  assert.deepEqual(bad.extra, ["extra.jpg"]);

  await assert.rejects(
    verifyManifest(root, {
      ...manifest,
      entries: [{ path: "../escape.jpg", bytes: 1, sha256: "a".repeat(64) }],
    }),
    /validation/,
  );

  // Reject symbolic links in evidence directory.
  const linkDir = await mkdtemp(join(tmpdir(), "seascape-link-"));
  t.after(() => rm(linkDir, { recursive: true, force: true }));
  await symlink(join(root, "extra.jpg"), join(linkDir, "link.jpg"));
  await assert.rejects(createManifest(linkDir), /Symbolic links/);
});

test("T30 security headers, SPA fallback, CORS rejections and source XSS hygiene hold", async () => {
  const headers = await readFile("public/_headers", "utf8");
  for (const required of [
    "X-Content-Type-Options: nosniff",
    "Referrer-Policy: no-referrer",
    "X-Frame-Options: DENY",
    "Permissions-Policy: camera=(), geolocation=(), microphone=()",
    "frame-ancestors 'none'",
    "script-src 'self'",
    "Cache-Control: private, no-store",
  ]) {
    assert.ok(headers.includes(required), required);
  }
  const headerValues = headers
    .split("\n")
    .filter((line) => line.startsWith("  "))
    .join("\n");
  assert.doesNotMatch(headerValues, /unsafe-inline|unsafe-eval|\*/i);
  const redirects = await readFile("public/_redirects", "utf8");
  assert.match(redirects, /^\/\*\s+\/index\.html\s+200/m);

  // Verify no dangerous DOM/eval/browser-storage patterns exist under src/.
  async function scanDir(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await scanDir(full);
      else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
        const text = await readFile(full, "utf8");
        assert.doesNotMatch(
          text,
          /dangerouslySetInnerHTML|innerHTML|outerHTML|document\.write|\beval\(|new Function|localStorage|sessionStorage|indexedDB/,
          full,
        );
      }
    }
  }
  await scanDir("src");

  const route = handler("executive-overview", config, async () => Response.json({ id: id() }));
  for (const badOrigin of ["*", "null", "https://evil.invalid"]) {
    const res = await route(
      new Request(config.url + "/functions/v1/executive-overview", {
        method: "GET",
        headers: { origin: badOrigin, Authorization: "Bearer " + bearer() },
      }),
    );
    assert.equal(res.status, 403, badOrigin);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
  }
});

test("T31/T32 paused database errors and mid-flight role revocations fail safely", async () => {
  const paused = handler("executive-overview", config, async () => {
    throw new Error("socket hang up: " + config.service);
  });
  const pausedRes = await paused(
    new Request(config.url + "/functions/v1/executive-overview", {
      method: "GET",
      headers: { origin: config.origins[0], Authorization: "Bearer " + bearer() },
    }),
  );
  assert.equal(pausedRes.status, 503);
  const pausedBody = await pausedRes.text();
  assert.ok(!pausedBody.includes(config.service));
  assert.ok(!pausedBody.includes("socket hang up"));

  const revoked = handler("submit-inspection", config, async (url) => {
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: id() });
    return Response.json({ code: "42501", message: config.service }, { status: 403 });
  });
  const revokedRes = await revoked(
    new Request(config.url + "/functions/v1/submit-inspection", {
      method: "POST",
      headers: {
        origin: config.origins[0],
        Authorization: "Bearer " + bearer(),
        "content-type": "application/json",
      },
      body: JSON.stringify({ draftId: id(), expectedVersion: 1 }),
    }),
  );
  assert.equal(revokedRes.status, 403);
  const revokedBody = await revokedRes.json();
  assert.equal(revokedBody.error.code, "FORBIDDEN");
  assert.ok(!JSON.stringify(revokedBody).includes(config.service));
});
