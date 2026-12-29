import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
import {
  assetType,
  categoryForAssetType,
  fleet,
} from "../../supabase/functions/_shared/contracts.ts";
import { localConfig, productionConfig } from "../../src/features/auth/provider.ts";

// Deterministic UUID derived from SHA-256 so re-running an import replays safely.
export function deterministicKey(seed) {
  const hex = createHash("sha256")
    .update("seascape-fleet-import:" + seed)
    .digest("hex");
  const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
}

export function normalizeCode(raw) {
  const trimmed = String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, " ");
  return trimmed || null;
}

export function parseCsv(text) {
  const input = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\r") {
      if (input[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (inQuotes) throw new Error("Malformed CSV: unclosed quoted field.");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

const requiredHeaders = ["site", "asset_type", "fleet_code"];

export function validateAssetCsv(text, defaultDate) {
  const rawRows = parseCsv(text);
  if (rawRows.length < 2) {
    throw new Error("CSV must include a header row and at least one asset row.");
  }
  const headers = rawRows[0].map((h) => h.trim().toLowerCase());
  for (const h of requiredHeaders) {
    if (!headers.includes(h)) throw new Error("Missing required CSV column: " + h);
  }
  const idx = (name) => headers.indexOf(name);
  const errors = [];
  const warnings = [];
  const assets = [];
  const seenFleetCodes = new Map();
  const seenPlates = new Map();
  const seenSerials = new Map();

  for (let i = 1; i < rawRows.length; i++) {
    const lineNo = i + 1;
    const cols = rawRows[i];
    const get = (name) => {
      const pos = idx(name);
      return pos >= 0 ? String(cols[pos] ?? "").trim() : "";
    };
    const site = get("site");
    const rawType = get("asset_type").toLowerCase().replace(/\s+/g, "_");
    const parsedType = assetType.safeParse(rawType);
    const fleetCode = normalizeCode(get("fleet_code"));
    const registration = normalizeCode(get("registration"));
    const serialNo = get("serial_no").trim() || null;
    const rawYear = get("year_of_manufacture");
    const yearOfManufacture = rawYear ? Number(rawYear) : null;
    const rawActive = get("active").toLowerCase();
    const active =
      rawActive === "" || rawActive === "true" || rawActive === "yes" || rawActive === "1";
    const activeFrom = get("active_from") || defaultDate;

    if (!site) errors.push(`Row ${lineNo}: missing site name.`);
    if (!parsedType.success) errors.push(`Row ${lineNo}: invalid asset_type "${rawType}".`);
    if (!fleetCode) errors.push(`Row ${lineNo}: missing fleet_code.`);
    if (
      rawYear &&
      (!Number.isInteger(yearOfManufacture) || yearOfManufacture < 1950 || yearOfManufacture > 2100)
    ) {
      errors.push(`Row ${lineNo}: invalid year_of_manufacture "${rawYear}".`);
    }

    const identifierStatus = registration ? "verified" : serialNo ? "serial_only" : "pending_plate";
    if (identifierStatus === "pending_plate") {
      warnings.push(
        `Row ${lineNo} (${fleetCode ?? "unknown"}): plate number blank; flagged as pending_plate.`,
      );
    }
    if (fleetCode) {
      if (seenFleetCodes.has(fleetCode)) {
        errors.push(
          `Row ${lineNo}: duplicate fleet_code "${fleetCode}" (also row ${seenFleetCodes.get(fleetCode)}).`,
        );
      } else {
        seenFleetCodes.set(fleetCode, lineNo);
      }
    }
    if (registration) {
      if (seenPlates.has(registration)) {
        errors.push(
          `Row ${lineNo}: duplicate registration "${registration}" (also row ${seenPlates.get(registration)}).`,
        );
      } else {
        seenPlates.set(registration, lineNo);
      }
    }
    if (serialNo) {
      if (seenSerials.has(serialNo)) {
        errors.push(
          `Row ${lineNo}: duplicate serial_no "${serialNo}" (also row ${seenSerials.get(serialNo)}).`,
        );
      } else {
        seenSerials.set(serialNo, lineNo);
      }
    }

    if (site && parsedType.success && fleetCode) {
      const check = fleet.safeParse({
        idempotencyKey: deterministicKey("validate:" + fleetCode),
        action: "create",
        entity: "vehicles",
        data: {
          siteId: "00000000-0000-4000-8000-000000000001",
          registration,
          fleetCode,
          serialNo,
          yearOfManufacture,
          assetType: parsedType.data,
          identifierStatus,
          active,
          activeFrom,
          activeUntil: null,
        },
      });
      if (!check.success) {
        errors.push(`Row ${lineNo} (${fleetCode}): failed schema validation.`);
        continue;
      }
      assets.push({
        site,
        fleetCode,
        registration,
        serialNo,
        yearOfManufacture,
        assetType: parsedType.data,
        category: categoryForAssetType(parsedType.data),
        identifierStatus,
        active,
        activeFrom,
      });
    }
  }

  const bySite = {};
  const byType = {};
  const byStatus = {};
  for (const a of assets) {
    bySite[a.site] = (bySite[a.site] ?? 0) + 1;
    byType[a.assetType] = (byType[a.assetType] ?? 0) + 1;
    byStatus[a.identifierStatus] = (byStatus[a.identifierStatus] ?? 0) + 1;
  }

  return {
    ok: errors.length === 0,
    totalRows: rawRows.length - 1,
    validCount: assets.length,
    bySite,
    byType,
    byStatus,
    warnings,
    errors,
    assets,
  };
}

export async function assertOutsideRepo(filePath, repoRoot) {
  const realFile = await realpath(resolve(filePath));
  const realRepo = await realpath(resolve(repoRoot));
  if (realFile === realRepo || realFile.startsWith(realRepo + sep)) {
    throw new Error(
      "Refusing to read a real fleet CSV located inside the Git repository. Store client data outside Git.",
    );
  }
  return realFile;
}

function isServiceRoleToken(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return false;
    const payload = JSON.parse(
      Buffer.from(parts[1].replaceAll("-", "+").replaceAll("_", "/"), "base64").toString("utf8"),
    );
    return payload?.role === "service_role";
  } catch {
    return false;
  }
}

export function resolveImportTarget({ remote = false, confirmHost = "", env = process.env } = {}) {
  const rawUrl = env.FLEET_IMPORT_URL ?? (remote ? "" : "http://127.0.0.1:54321");
  const anon = env.FLEET_IMPORT_ANON_KEY ?? "";
  const token = env.FLEET_IMPORT_TOKEN ?? "";

  if (!anon || !token) {
    throw new Error("Set FLEET_IMPORT_ANON_KEY and FLEET_IMPORT_TOKEN in your environment.");
  }
  if (/\s/.test(token) || isServiceRoleToken(token)) {
    throw new Error(
      "FLEET_IMPORT_TOKEN must be an individual Administrator session token, never a service_role key.",
    );
  }

  if (remote) {
    const cfg = productionConfig(rawUrl, anon);
    if (!cfg) {
      throw new Error(
        "Remote apply requires an exact https://<project>.supabase.co FLEET_IMPORT_URL and a public publishable/anon key.",
      );
    }
    const hostname = new URL(cfg.url).hostname.toLowerCase();
    if (!confirmHost || confirmHost.trim().toLowerCase() !== hostname) {
      throw new Error(
        `Remote apply requires --confirm-host=${hostname} to confirm the target project.`,
      );
    }
    return { url: cfg.url, anon: cfg.key, token, remote: true };
  }

  const cfg = localConfig(rawUrl, anon);
  if (!cfg) {
    throw new Error(
      "Only loopback http://127.0.0.1:54321 with a public key is permitted in local apply mode (pass --remote --confirm-host=<host> for HTTPS).",
    );
  }
  return { url: cfg.url, anon: cfg.key, token, remote: false };
}

export async function applyAssets(assets, target, fetchImpl = fetch) {
  const headers = {
    apikey: target.anon,
    Authorization: "Bearer " + target.token,
    "Content-Type": "application/json",
  };
  const callEdge = async (body) => {
    const res = await fetchImpl(target.url + "/functions/v1/fleet-mutate", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const code = typeof json?.error?.code === "string" ? ` (${json.error.code})` : "";
      throw new Error(`Import request failed with HTTP ${res.status}${code}.`);
    }
    return json;
  };
  const sitesRes = await fetchImpl(target.url + "/rest/v1/sites?select=id,name&limit=100", {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!sitesRes.ok) throw new Error(`Failed to read existing sites (HTTP ${sitesRes.status}).`);
  const siteMap = new Map((await sitesRes.json()).map((s) => [s.name.toLowerCase(), s.id]));

  let createdSites = 0;
  let replayedSites = 0;
  let createdVehicles = 0;
  let replayedVehicles = 0;
  const earliestDate = assets.map((a) => a.activeFrom).sort()[0];
  for (const siteName of new Set(assets.map((a) => a.site))) {
    if (siteMap.has(siteName.toLowerCase())) continue;
    const created = await callEdge({
      idempotencyKey: deterministicKey("site:" + siteName.toLowerCase()),
      action: "create",
      entity: "sites",
      data: { name: siteName, active: true, activeFrom: earliestDate, activeUntil: null },
    });
    siteMap.set(siteName.toLowerCase(), created.id);
    if (created.replayed) replayedSites++;
    else createdSites++;
  }

  for (const asset of assets) {
    const siteId = siteMap.get(asset.site.toLowerCase());
    const result = await callEdge({
      idempotencyKey: deterministicKey("vehicle:" + asset.fleetCode),
      action: "create",
      entity: "vehicles",
      data: {
        siteId,
        registration: asset.registration,
        fleetCode: asset.fleetCode,
        serialNo: asset.serialNo,
        yearOfManufacture: asset.yearOfManufacture,
        assetType: asset.assetType,
        identifierStatus: asset.identifierStatus,
        active: asset.active,
        activeFrom: asset.activeFrom,
        activeUntil: null,
      },
    });
    if (result.replayed) replayedVehicles++;
    else createdVehicles++;
  }
  return {
    target: target.remote ? new URL(target.url).hostname : target.url,
    createdSites,
    replayedSites,
    createdVehicles,
    replayedVehicles,
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const csvPath = args.find((a) => !a.startsWith("--"));
  const apply = args.includes("--apply");
  const remote = args.includes("--remote");
  const allowTemp = args.includes("--allow-temp");
  const confirmArg = args.find((a) => a.startsWith("--confirm-host="));
  const confirmHost = confirmArg ? confirmArg.slice("--confirm-host=".length) : "";
  const defaultDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Colombo" }).format(
    new Date(),
  );
  if (!csvPath) {
    throw new Error(
      "Usage: node scripts/fleet/import-assets.mjs /secure/outside-git/assets.csv [--apply] [--remote --confirm-host=<project>.supabase.co]",
    );
  }
  if (remote && allowTemp) {
    throw new Error("--allow-temp cannot be combined with --remote.");
  }
  const targetPath = allowTemp ? resolve(csvPath) : await assertOutsideRepo(csvPath, process.cwd());
  const report = validateAssetCsv(await readFile(targetPath, "utf8"), defaultDate);
  const { assets, ...summary } = report;
  if (!report.ok) {
    console.log(JSON.stringify({ mode: "dry-run", ...summary }, null, 2));
    process.exitCode = 1;
  } else if (!apply) {
    console.log(JSON.stringify({ mode: "dry-run", ...summary }, null, 2));
  } else {
    const target = resolveImportTarget({ remote, confirmHost });
    const applied = await applyAssets(assets, target);
    console.log(
      JSON.stringify({ mode: remote ? "apply-remote" : "apply", ...summary, applied }, null, 2),
    );
  }
}
