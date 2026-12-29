import { existsSync, writeFileSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { localStack } from "./local-fixture.mjs";

localStack();
const file = "supabase/functions/.env.worker.local";
const mode = process.argv[2];
if (mode === "serve") {
  if (!existsSync(file))
    writeFileSync(
      file,
      readFileSync("supabase/functions/.env.example", "utf8") +
        "\nSYNC_WORKER_SECRET=" +
        randomBytes(32).toString("hex") +
        "\n",
      { mode: 0o600, flag: "wx" },
    );
  if (!/^INTEGRATION_MODE=mock$/m.test(readFileSync(file, "utf8")))
    throw new Error("Expected local mock mode");
  // GoTrue v2.186.0 signs ES256 JWTs that the local v1.70.0 edge gateway rejects with
  // asymmetricTypeCheck when verify_jwt uses the legacy HS256 secret; every handler still
  // independently verifies the bearer via GET /auth/v1/user (or x-worker-secret for sync-worker).
  const result = spawnSync(
    "npx",
    ["--yes", "supabase@2.75.0", "functions", "serve", "--no-verify-jwt", "--env-file", file],
    { stdio: "inherit" },
  );
  process.exitCode = result.status ?? 1;
} else if (mode === "sync" || mode === "reconcile" || mode === "watch") {
  const secret = readFileSync(file, "utf8").match(/^SYNC_WORKER_SECRET=([a-f0-9]{64})$/m)?.[1];
  if (!secret) throw new Error("Start the local functions first.");
  async function invoke(reconcile) {
    const response = await fetch(
      "http://127.0.0.1:54321/functions/v1/sync-worker" + (reconcile ? "?mode=reconcile" : ""),
      {
        method: "POST",
        headers: { "x-worker-secret": secret, "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(120000),
        redirect: "error",
      },
    );
    if (!response.ok) throw new Error("Local worker failed. Verify the disposable setup.");
    const { done, retry, dead, stale, repaired } = await response.json();
    console.log({ done, retry, dead, stale, repaired });
  }
  if (mode === "watch") {
    console.log("Local mock worker running. Press Ctrl+C to stop.");
    for (let n = 0; ; n++) {
      try {
        await invoke(false);
        if (n % 20 === 0) await invoke(true);
      } catch {
        console.error("Local worker unavailable. Will retry on the next cycle.");
      }
      await sleep(30000);
    }
  } else await invoke(mode === "reconcile");
} else throw new Error("Unknown local operation");
