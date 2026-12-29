import { performance } from "node:perf_hooks";
import { sanitizeMetadata } from "../../supabase/functions/_shared/audit.ts";
import { buildReportCsv, storageAlertLevel } from "../../supabase/functions/_shared/reporting.ts";

export function percentile(samples, p) {
  if (!samples.length) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

export function estimateCapacity({
  vehiclesPerDay,
  photosPerInspection,
  avgPhotoBytes,
  itemsPerInspection = 27,
  viewerCount = 20,
  viewsPerUserPerDay = 10,
}) {
  const inspectionsPerYear = vehiclesPerDay * 365;
  const responsesPerYear = inspectionsPerYear * itemsPerInspection;
  const photos30dBytes = vehiclesPerDay * photosPerInspection * avgPhotoBytes * 30;
  const photos365dBytes = vehiclesPerDay * photosPerInspection * avgPhotoBytes * 365;
  const egressMonthlyBytes = viewerCount * viewsPerUserPerDay * avgPhotoBytes * 30;
  // Rough row-level estimate before PostgreSQL toast/WAL/index overhead (~280 B/response avg).
  const dbEstimatedAnnualBytes = responsesPerYear * 280 + inspectionsPerYear * 900;
  // Annual Sheets cells: Inspections (17 cols), Responses (8 cols), Evidence (7 cols).
  const sheetCellsAnnual =
    inspectionsPerYear * 17 + responsesPerYear * 8 + vehiclesPerDay * photosPerInspection * 365 * 7;

  return {
    inputs: {
      vehiclesPerDay,
      photosPerInspection,
      avgPhotoBytes,
      itemsPerInspection,
      viewerCount,
      viewsPerUserPerDay,
    },
    annual: {
      inspections: inspectionsPerYear,
      responseRows: responsesPerYear,
      sheetCells: sheetCellsAnnual,
      sheetAlert: storageAlertLevel(sheetCellsAnnual, 20_000_000),
      dbEstimatedBytes: dbEstimatedAnnualBytes,
      dbAlert: storageAlertLevel(dbEstimatedAnnualBytes, 500_000_000),
      photoBytes30d: photos30dBytes,
      photoBytes365d: photos365dBytes,
      driveAlert365d: storageAlertLevel(photos365dBytes, 15_000_000_000),
      egressMonthlyBytes,
      egressAlertMonthly: storageAlertLevel(egressMonthlyBytes, 5_000_000_000),
    },
  };
}

function measure(fn, iterations = 15) {
  const samples = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  return {
    iterations,
    p50Ms: percentile(samples, 50),
    p95Ms: percentile(samples, 95),
    maxMs: percentile(samples, 100),
  };
}

if (import.meta.main) {
  const rows = Array.from({ length: 1000 }, (_, i) => ({
    reference: `INS-20261229-${i + 1}`,
    inspectionDate: "2026-12-29",
    submittedAt: "2026-12-29T04:00:00Z",
    registration: `DEMO-${String((i % 100) + 1).padStart(3, "0")}`,
    site: i % 2 === 0 ? "Colombo North" : "Galle Depot",
    supervisor: "Supervisor 01",
    driver: "Driver 01",
    mileageKm: 10000 + i * 15,
    template: "demo-road v1",
    status: i % 5 === 0 ? "Defects recorded" : "No defects recorded",
    defectCount: i % 5 === 0 ? 1 : 0,
    openDefectCount: i % 5 === 0 ? 1 : 0,
    correctionCount: 0,
    syncStatus: "synced",
    attested: true,
    additionalRemarks:
      i % 7 === 0 ? "=SUM(A1:A2) පරීක්ෂාව සම්පූර්ණයි" : "රථය පරීක්ෂා කරන ලදී (Synthetic note)",
  }));
  const sampleMeta = {
    action: "account.change-role",
    nested: { role: "junior", sites: ["site-a", "site-b"], token: "redacted-in-bench" },
    note: "Synthetic audit payload",
  };
  let lastCsvBytes = 0;
  const csvBench = measure(() => {
    lastCsvBytes = Buffer.byteLength(buildReportCsv(rows), "utf8");
  }, 15);
  const sanitizeBench = measure(() => {
    for (let i = 0; i < 1000; i++) sanitizeMetadata(sampleMeta);
  }, 15);

  const scenarios = [
    estimateCapacity({ vehiclesPerDay: 30, photosPerInspection: 1, avgPhotoBytes: 150_000 }),
    estimateCapacity({ vehiclesPerDay: 50, photosPerInspection: 2, avgPhotoBytes: 200_000 }),
    estimateCapacity({ vehiclesPerDay: 100, photosPerInspection: 3, avgPhotoBytes: 250_000 }),
  ];

  console.log(
    JSON.stringify(
      {
        note: "Local CPU and formula estimates only. Measure live Supabase, Drive and 4G p95 separately before launch.",
        generatedAt: new Date().toISOString(),
        benchmarks: {
          csv1000Rows: { ...csvBench, outputBytes: lastCsvBytes },
          sanitize1000Events: sanitizeBench,
        },
        scenarios,
      },
      null,
      2,
    ),
  );
}
