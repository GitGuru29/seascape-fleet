import { compareKeys } from "../../scripts/reconcile/check.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { handler } from "../../supabase/functions/_shared/handler.ts";
import {
  providerFailure,
  googleClient,
  tokenUrl,
  scope,
  sheetsAdapter,
  driveAdapter,
} from "../../supabase/functions/_shared/google.ts";
import {
  columns,
  mirror,
  memorySheets,
  runWorker,
  retryDelay,
} from "../../supabase/functions/_shared/mirror.ts";
import { authorization, provision } from "../../scripts/bootstrap-google/index.mjs";

const id = () => crypto.randomUUID();
const book = "book-" + id();
const row = {
  tab: "Corrections",
  row: 2,
  values: [id(), id(), "=1+2", "Clarification", id(), "2026-12-29T01:34:56Z"],
};
function worker({
  sheets,
  attempts = 1,
  accepted = true,
  reconcile = false,
  packet = { book, rows: [row] },
}) {
  const job = { id: id(), token: id(), attempts };
  let settled;
  const rpc = async (name, args) => {
    if (name === "claim_sync_jobs") {
      assert.equal(args.p_limit, 3);
      assert.equal(args.p_reconcile, reconcile);
      return { jobs: [job] };
    }
    assert.equal(args.p_job, job.id);
    assert.equal(args.p_token, job.token);
    if (name === "sync_packet") return packet;
    assert.equal(name, "settle_sync_job");
    settled = args;
    return { accepted };
  };
  return runWorker(rpc, sheets, "google", reconcile).then((counts) => ({ counts, settled }));
}
test("T20 worker honors retry intervals, caps attempts, treats missing setup as permanent and drops stale results", async () => {
  for (const status of [429, 503]) {
    const error = providerFailure(
      new Response("private", { status, headers: { "retry-after": "150" } }),
    );
    const sheets = {
      read() {
        throw error;
      },
    };
    const { counts, settled } = await worker({ sheets });
    assert.equal(counts.retry, 1);
    assert.equal(settled.p_error, status === 429 ? "QUOTA" : "TEMPORARY");
    assert.equal(settled.p_delay, 150);
    assert.equal((await worker({ sheets, attempts: 8 })).counts.dead, 1);
  }
  assert.equal(retryDelay(2, 0, 0), 120);
  assert.equal(retryDelay(10, 0, 1), 14400);
  const missing = await worker({ packet: { book: null } });
  assert.equal(missing.counts.dead, 1);
  assert.equal(missing.settled.p_error, "SETUP_REQUIRED");
  const { sheets } = memorySheets();
  const stale = await worker({ sheets, accepted: false });
  assert.equal(stale.counts.stale, 1);
  assert.equal(stale.counts.done, 0);
});
test("T21 same mapped row survives uncertain write and repairs missing data on reconciliation", async () => {
  const { sheets, cells } = memorySheets();
  let writes = 0;
  const interrupted = {
    ...sheets,
    async write(b, rows) {
      writes++;
      await sheets.write(b, rows);
      throw new Error("lost response");
    },
  };
  assert.equal((await worker({ sheets: interrupted })).counts.retry, 1);
  assert.equal((await worker({ sheets: interrupted, attempts: 2 })).counts.done, 1);
  assert.equal(writes, 1);
  assert.equal(cells.size, 1);
  cells.clear();
  const repair = await worker({ sheets, reconcile: true });
  assert.equal(repair.counts.repaired, 1);
  assert.equal(repair.settled.p_repaired, true);
  assert.deepEqual([...cells.values()], [row.values]);
});
test("T22 key drift or partially occupied rows block the entire batch before any overwrite", async () => {
  for (const key of [id(), ""]) {
    const { sheets, cells } = memorySheets();
    const other = { ...row, row: 3, values: [key, "Manual edit"] };
    await sheets.write(book, [other]);
    const { counts, settled } = await worker({
      sheets,
      packet: { book, rows: [row, { ...row, row: 3 }] },
    });
    assert.equal(counts.dead, 1);
    assert.equal(settled.p_error, "ROW_DRIFT");
    assert.deepEqual([...cells.values()], [other.values]);
  }
});
test("T20 worker accepts a private credential and empty body only, never a browser origin or caller job selection", async () => {
  const config = { mode: "mock", url: "http://127.0.0.1:54321", service: id(), workerSecret: id() };
  let calls = 0;
  const route = handler("sync-worker", config, async (url, init) => {
    calls++;
    assert.ok(url.endsWith("/claim_sync_jobs"));
    assert.equal(JSON.parse(init.body).p_reconcile, true);
    return Response.json({ jobs: [] });
  });
  const run = (secret, body = {}, extra = {}) =>
    route(
      new Request(config.url + "/?mode=reconcile", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json", "x-worker-secret": secret, ...extra },
      }),
    );
  assert.equal((await run("")).status, 401);
  assert.equal((await run(id())).status, 401);
  assert.equal(
    (await run(config.workerSecret, {}, { origin: "https://test.invalid" })).status,
    403,
  );
  assert.equal((await run(config.workerSecret, { jobId: id() })).status, 422);
  assert.equal(calls, 0);
  assert.equal((await run(config.workerSecret)).status, 200);
  assert.equal(calls, 1);
});
test("Sheets adapter grows a bounded grid, validates headers, then writes literal values at a fixed range", async () => {
  const writes = [];
  let header = columns.Corrections;
  const adapter = sheetsAdapter({
    async check(key) {
      assert.equal(key, book);
    },
    async json(api, path, body) {
      assert.equal(api, "sheets");
      if (path.includes("?fields="))
        return {
          sheets: [
            {
              properties: {
                sheetId: 1,
                title: "Corrections",
                gridProperties: { rowCount: 1, columnCount: 26 },
              },
            },
          ],
        };
      if (path.includes("batchGet")) {
        assert.deepEqual(new URLSearchParams(path.split("?")[1]).getAll("ranges"), [
          "'Corrections'!A1:F1",
          "'Corrections'!A2:F2",
        ]);
        return { valueRanges: [{ values: [header] }, {}] };
      }
      writes.push(body);
      return { totalUpdatedRows: 1, responses: [{}] };
    },
  });
  assert.equal(await mirror(adapter, book, [row]), 1);
  assert.equal(writes[0].requests[0].appendDimension.length, 500);
  assert.deepEqual(writes[1], {
    valueInputOption: "RAW",
    data: [{ range: "'Corrections'!A2:F2", values: [row.values] }],
  });
  header = ["bad header"];
  await assert.rejects(mirror(adapter, book, [row]), /HEADER_DRIFT/);
  assert.equal(writes.filter((x) => x.data).length, 1);
});
test("Drive adapter reuses the bound file ID and records only app identifiers in multipart metadata", async () => {
  const reservation = {
    draftId: id(),
    vehicleId: id(),
    photoId: id(),
    fileId: id(),
    mime: "image/jpeg",
    date: "2026-12-29",
  };
  const names = [];
  const drive = driveAdapter(
    {
      root: id(),
      check: async () => {},
      request: async (api, path, options) => {
        assert.equal(api, "upload");
        assert.match(path, /uploadType=multipart/);
        const meta = JSON.parse((await options.body.text()).split("\r\n")[3]);
        assert.equal(meta.id, reservation.fileId);
        assert.deepEqual(meta.appProperties, {
          photo_id: reservation.photoId,
          inspection_id: reservation.draftId,
        });
        assert.equal(meta.name, reservation.photoId + ".jpg");
      },
    },
    async (_, args) => {
      names.push(args.p_name);
      return { id: id() };
    },
  );
  await drive.put(reservation, new Uint8Array([123]));
  assert.deepEqual(names, ["Evidence", "2026", "12", reservation.vehicleId, reservation.draftId]);
});
test("Owner consent uses drive.file, S256, offline access and rejects unverified callbacks", () => {
  const flow = authorization(id(), "http://127.0.0.1:8080/");
  const params = flow.url.searchParams;
  assert.equal(params.get("scope"), scope);
  assert.equal(params.get("access_type"), "offline");
  assert.equal(params.get("code_challenge_method"), "S256");
  assert.equal(
    params.get("code_challenge"),
    createHash("sha256").update(flow.verifier).digest("base64url"),
  );
  const callback = "/?state=" + params.get("state") + "&code=ok";
  assert.equal(flow.code(callback), "ok");
  for (const u of [
    "/?state=wrong&code=ok",
    "https://elsewhere.invalid" + callback,
    callback + "&code=another",
    callback + "&error=denied",
    callback + "&state=other",
  ])
    assert.throws(() => flow.code(u));
});
test("Owner setup checks identity before creating anything, reuses the same annual register and fails closed on drift", async () => {
  const files = new Map();
  let checked = false,
    headers;
  const fake = {
    async owner() {
      checked = true;
    },
    async check(key) {
      assert.ok([...files.values()].includes(key));
    },
    async json(api, path, body) {
      assert.ok(checked);
      if (api === "drive") {
        if (body) {
          const key = id();
          files.set(body.appProperties.fleet_resource, key);
          return { id: key };
        }
        const query = new URLSearchParams(path.split("?")[1]).get("q");
        const key = files.get(query.match(/value='([^']+)'/)[1]);
        return { files: key ? [{ id: key }] : [] };
      }
      if (path.includes("?fields=")) return { sheets: [{ properties: { sheetId: 0 } }] };
      if (path.includes("batchGet")) return { valueRanges: headers };
      if (body.data) headers = body.data;
      return {};
    },
  };
  const resources = await provision(fake, "2026");
  assert.equal(files.size, 6);
  assert.deepEqual(await provision(fake, "2026"), resources);
  assert.equal(files.size, 6);
  headers = [];
  await assert.rejects(provision(fake, "2026"), /Header mismatch/);
});
test("OAuth refresh is server-side, cached and retried once on 401, with revoked grants and public files rejected", async () => {
  const secrets = {
    clientId: id(),
    clientSecret: id(),
    owner: "owner@example.invalid",
    root: id(),
    refresh: id(),
  };
  let refresh = 0,
    access = 0,
    key;
  const client = googleClient(secrets, async (url, init) => {
    if (url === tokenUrl) {
      refresh++;
      assert.equal(init.body.get("refresh_token"), secrets.refresh);
      key = id();
      return Response.json({ access_token: key, scope, expires_in: 3600 });
    }
    assert.equal(init.headers.get("authorization"), "Bearer " + key);
    access++;
    if (access === 1) return new Response(null, { status: 401 });
    return Response.json({
      user: { emailAddress: secrets.owner },
      ownedByMe: true,
      shared: true,
      owners: [{ emailAddress: secrets.owner }],
    });
  });
  await client.owner();
  await assert.rejects(client.check(secrets.root), /PRIVATE_ACCESS/);
  assert.equal(refresh, 2);
  assert.equal(access, 3);
  const revoked = googleClient(secrets, async () =>
    Response.json({ error: "invalid_grant", description: secrets.refresh }, { status: 400 }),
  );
  await assert.rejects(revoked.owner(), { message: "RECONNECT" });
});
test("T22 independent key comparison counts missing, duplicate and displaced rows across bounded pages", async () => {
  const windows = [];
  const report = await compareKeys(
    2005,
    async (start) =>
      start === 2
        ? new Map([
            [2, "a"],
            [3, "b"],
            [4, "c"],
          ])
        : new Map([[2002, "d"]]),
    async (start, end) => {
      windows.push([start, end]);
      return start === 2 ? [["a"], [], ["b"], ["a"]] : [["d"]];
    },
  );
  assert.deepEqual(windows, [
    [2, 2001],
    [2002, 2005],
  ]);
  assert.deepEqual(report, { mapped: 4, filled: 4, missing: 1, changed: 1, unexpected: 1 });
});
test("T15 Drive downloads enforce both app properties, declared size and type before serving any bytes", async () => {
  const expected = { photoId: id(), draftId: id(), mime: "image/jpeg", bytes: 4 };
  const meta = {
    mimeType: expected.mime,
    size: "4",
    appProperties: { photo_id: expected.photoId, inspection_id: id() },
  };
  let reads = 0;
  const drive = driveAdapter(
    {
      check: async () => meta,
      request: async () => {
        reads++;
        return new Response(new Uint8Array(4));
      },
    },
    async () => {},
  );
  await assert.rejects(drive.get(book, expected), /HASH_MISMATCH/);
  assert.equal(reads, 0);
  meta.appProperties.inspection_id = expected.draftId;
  assert.deepEqual(await drive.get(book, expected), new Uint8Array(4));
  assert.equal(reads, 1);
});
