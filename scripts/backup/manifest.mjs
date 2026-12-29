import { createHash } from "node:crypto";
import { lstat, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

export const manifestSchema = "seascape-evidence-manifest-v1";

function toPosix(path) {
  return path.split(sep).join("/");
}

async function walkFiles(root, current, entries) {
  const names = (await readdir(current)).sort();
  for (const name of names) {
    if (name === ".DS_Store") continue;
    const full = join(current, name);
    const info = await lstat(full);
    if (info.isSymbolicLink()) {
      throw new Error("Symbolic links are not allowed in evidence directories.");
    }
    if (info.isDirectory()) {
      await walkFiles(root, full, entries);
      continue;
    }
    if (!info.isFile()) {
      throw new Error("Only regular files are supported in evidence directories.");
    }
    const bytes = await readFile(full);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    entries.push({
      path: toPosix(relative(root, full)),
      bytes: bytes.byteLength,
      sha256,
    });
  }
}

export async function createManifest(evidenceDir) {
  const root = await realpath(resolve(evidenceDir));
  const entries = [];
  await walkFiles(root, root, entries);
  entries.sort((a, b) => a.path.localeCompare(b.path));
  const totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  return {
    schema: manifestSchema,
    createdAt: new Date().toISOString(),
    fileCount: entries.length,
    totalBytes,
    entries,
  };
}

export async function verifyManifest(evidenceDir, manifest) {
  if (!manifest || manifest.schema !== manifestSchema || !Array.isArray(manifest.entries)) {
    throw new Error("Unsupported or invalid manifest format.");
  }
  const actual = await createManifest(evidenceDir);
  const actualByPath = new Map(actual.entries.map((e) => [e.path, e]));
  const expectedByPath = new Map();
  const missing = [];
  const mismatched = [];

  for (const entry of manifest.entries) {
    if (
      typeof entry?.path !== "string" ||
      !entry.path ||
      entry.path.startsWith("/") ||
      entry.path.split("/").includes("..") ||
      typeof entry.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(entry.sha256) ||
      !Number.isInteger(entry.bytes) ||
      entry.bytes < 0
    ) {
      throw new Error("Manifest entry failed validation.");
    }
    if (expectedByPath.has(entry.path)) {
      throw new Error("Duplicate path detected in manifest.");
    }
    expectedByPath.set(entry.path, entry);
    const found = actualByPath.get(entry.path);
    if (!found) {
      missing.push(entry.path);
      continue;
    }
    if (found.sha256 !== entry.sha256 || found.bytes !== entry.bytes) {
      mismatched.push({
        path: entry.path,
        expectedBytes: entry.bytes,
        actualBytes: found.bytes,
        expectedSha256: entry.sha256,
        actualSha256: found.sha256,
      });
    }
  }

  const extra = actual.entries.filter((e) => !expectedByPath.has(e.path)).map((e) => e.path);

  return {
    ok: missing.length === 0 && mismatched.length === 0 && extra.length === 0,
    checkedFiles: manifest.entries.length,
    actualFiles: actual.fileCount,
    totalBytes: actual.totalBytes,
    missing,
    mismatched,
    extra,
  };
}

if (import.meta.main) {
  const [command, dir, manifestPath] = process.argv.slice(2);
  if (!dir || !manifestPath || (command !== "create" && command !== "verify")) {
    throw new Error(
      "Usage: node scripts/backup/manifest.mjs <create|verify> <evidenceDir> <manifestPath>",
    );
  }
  if (command === "create") {
    const manifest = await createManifest(dir);
    await writeFile(resolve(manifestPath), JSON.stringify(manifest, null, 2) + "\n", {
      mode: 0o600,
    });
    console.log(
      JSON.stringify({
        created: true,
        fileCount: manifest.fileCount,
        totalBytes: manifest.totalBytes,
      }),
    );
  } else {
    const parsed = JSON.parse(await readFile(resolve(manifestPath), "utf8"));
    const report = await verifyManifest(dir, parsed);
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  }
}
