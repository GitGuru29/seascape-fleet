import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assertOutsideRepo,
  deterministicKey,
  normalizeCode,
  parseCsv,
  validateAssetCsv,
} from "../../scripts/fleet/import-assets.mjs";

test("parseCsv and normalizeCode handle quoted fields, BOM, spacing and CRLF", () => {
  assert.equal(normalizeCode("  syn - 01 "), "SYN-01");
  assert.equal(normalizeCode("   "), null);
  const rows = parseCsv('\uFEFFsite,note\r\n"Depot, North","Line ""A"""\r\n\r\n');
  assert.deepEqual(rows, [
    ["site", "note"],
    ["Depot, North", 'Line "A"'],
  ]);
  assert.throws(() => parseCsv('"unclosed'), /unclosed/);
});

test("validateAssetCsv checks all 6 asset types, flags pending plates and rejects duplicates", () => {
  const csv = [
    "site,asset_type,fleet_code,registration,serial_no,year_of_manufacture,active",
    "Site A,tipper,syn-t-01,wp ab-1234,,2019,true",
    "Site B,prime mover,syn-p-01,wp cd-5678,,2016,yes",
    "Site B,trailer,syn-tr-01,wp ef-9012,,2026,true",
    "Site C,truck,syn-h-01,,,2026,true",
    "Site A,forklift,syn-f-01,,SER-1001,2025,true",
    "Site D,loader,syn-l-01,wp gh-3456,,2024,true",
  ].join("\n");
  const report = validateAssetCsv(csv, "2026-12-29");
  assert.equal(report.ok, true);
  assert.equal(report.validCount, 6);
  assert.deepEqual(report.byStatus, { verified: 4, pending_plate: 1, serial_only: 1 });
  assert.equal(report.warnings.length, 1);
  assert.match(report.warnings[0], /SYN-H-01.*pending_plate/);
  assert.equal(report.assets.find((a) => a.fleetCode === "SYN-F-01")?.category, "equipment");
  assert.equal(report.assets.find((a) => a.fleetCode === "SYN-TR-01")?.category, "trailer");

  const dupCsv = [
    "site,asset_type,fleet_code,registration,serial_no,year_of_manufacture",
    "Site A,tipper,SYN-T-01,WP AB-1234,,2019",
    "Site A,tipper,syn-t-01,wp ab - 1234,,1899",
  ].join("\n");
  const bad = validateAssetCsv(dupCsv, "2026-12-29");
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.includes("duplicate fleet_code")));
  assert.ok(bad.errors.some((e) => e.includes("duplicate registration")));
  assert.ok(bad.errors.some((e) => e.includes("year_of_manufacture")));
});

test("deterministicKey produces stable UUIDs and assertOutsideRepo rejects files inside Git repo", async (t) => {
  const k1 = deterministicKey("vehicle:SYN-T-01");
  const k2 = deterministicKey("vehicle:SYN-T-01");
  const k3 = deterministicKey("vehicle:SYN-T-02");
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
  assert.match(k1, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

  await assert.rejects(assertOutsideRepo("README.md", process.cwd()), /outside Git/);
  const dir = await mkdtemp(join(tmpdir(), "seascape-import-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const outside = join(dir, "assets.csv");
  await writeFile(outside, "site,asset_type,fleet_code\n");
  assert.equal((await assertOutsideRepo(outside, process.cwd())).endsWith("assets.csv"), true);
});
