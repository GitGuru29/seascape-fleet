import test from "node:test";
import assert from "node:assert/strict";
import jpeg from "jpeg-js";
import { deflateSync, crc32 } from "node:zlib";
import {
  validateImage,
  BadPhoto,
  uploadEvidence,
  recoverEvidence,
  multipart,
  sha256,
} from "../../supabase/functions/_shared/photos.ts";
import { handler } from "../../supabase/functions/_shared/handler.ts";
import { sampleDirectory } from "../../src/features/administration/demo.ts";
import { sampleStore, sampleInspections } from "../../src/features/inspections/demo.ts";

const id = () => crypto.randomUUID();
const jpegBytes = jpeg.encode({ width: 4, height: 4, data: Buffer.alloc(64, 128) }).data;
const file = new Blob([jpegBytes], { type: "image/jpeg" });
const actor = { p_actor: id(), p_session: id() };
const draftId = id(),
  photoId = id();
const upload = { draftId, photoId, itemId: null, file };

function png(filter) {
  function word(n) {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
  }
  function chunk(name, data) {
    const bytes = Buffer.concat([Buffer.from(name), data]);
    return Buffer.concat([word(data.length), bytes, word(crc32(bytes))]);
  }
  return new Blob(
    [
      Buffer.from("89504e470d0a1a0a", "hex"),
      chunk("IHDR", Buffer.concat([word(1), word(1), Buffer.from([8, 2, 0, 0, 0])])),
      chunk("IDAT", deflateSync(Buffer.from([filter, 0, 0, 0]))),
      chunk("IEND", Buffer.alloc(0)),
    ],
    { type: "image/png" },
  );
}
test("T13 decodes JPEG and bounded PNG scanlines and rejects bad formats, size, metadata or corrupt images", async () => {
  assert.deepEqual(Buffer.from(await validateImage(file)), jpegBytes);
  assert.equal((await validateImage(png(0))).length, png(0).size);
  for (const f of [
    png(8),
    new Blob([jpegBytes], { type: "image/png" }),
    new Blob(["<svg/>"], { type: "image/jpeg" }),
    new Blob([Buffer.alloc(2097153)], { type: "image/jpeg" }),
    new Blob([jpegBytes.slice(0, 50), jpegBytes.slice(-2)], { type: file.type }),
    new Blob([jpegBytes.slice(0, 2), Buffer.from("ffe10002", "hex"), jpegBytes.slice(2)], {
      type: file.type,
    }),
  ])
    await assert.rejects(validateImage(f), BadPhoto);
});
test("T13 multipart enforces one file and rejects arbitrary caller paths and duplicate fields", async () => {
  const form = new FormData();
  const request = () => new Request("https://test.invalid", { method: "POST", body: form });
  form.set("draftId", draftId);
  form.set("photoId", photoId);
  form.set("file", file);
  assert.equal((await multipart(request())).file.size, file.size);
  form.set("fileId", id());
  await assert.rejects(multipart(request()), BadPhoto);
  form.delete("fileId");
  form.append("photoId", id());
  await assert.rejects(multipart(request()), BadPhoto);
});
test("T14 retries preserve the reserved ID and only complete a verified upload after a lost response", async () => {
  const calls = [];
  let bound = null,
    saved = null,
    generates = 0,
    ready = false;
  const rpc = async (name, { p_action, p_body, p_actor }) => {
    assert.equal(name, "photo_mutate");
    assert.equal(p_actor, actor.p_actor);
    calls.push(p_action);
    if (p_action === "reserve")
      return { status: ready ? "ready" : "reserved", lease: id(), fileId: bound };
    if (p_action === "bind") {
      bound ??= p_body.fileId;
      return { fileId: bound, date: "2026-12-29", vehicleId: id() };
    }
    if (p_action === "complete") ready = true;
    return {};
  };
  const drive = {
    generate: async () => {
      generates++;
      return id();
    },
    put: async (r, bytes) => {
      assert.equal(r.fileId, bound);
      if (calls.length > 3) saved = bytes;
      throw new Error("outage");
    },
    get: async (key) => {
      assert.equal(key, bound);
      return saved;
    },
  };
  const run = () => uploadEvidence(rpc, drive, actor, upload, "mock");
  await assert.rejects(run(), /outage/);
  assert.deepEqual(calls, ["reserve", "bind", "fail"]);
  const result = await run();
  assert.deepEqual(result, { photoId, status: "ready", hash: await sha256(jpegBytes) });
  assert.deepEqual(await run(), result);
  assert.equal(generates, 1);
  assert.deepEqual(calls.slice(3), ["reserve", "bind", "complete", "reserve"]);
});
test("T14 corrupt readback blocks completion even for a successful provider response", async () => {
  const calls = [];
  const rpc = async (_, { p_action }) => {
    calls.push(p_action);
    return { fileId: id(), lease: id() };
  };
  const drive = { put: async () => {}, get: async () => Buffer.alloc(file.size) };
  await assert.rejects(uploadEvidence(rpc, drive, actor, upload, "mock"), /HASH_MISMATCH/);
  assert.deepEqual(calls, ["reserve", "bind", "fail"]);
});
test("T15 private evidence checks identity and scope before and after reading, with no provider IDs in responses", async () => {
  const config = {
    url: "http://127.0.0.1:54321",
    anon: id(),
    service: id(),
    origins: [],
    mode: "mock",
  };
  const jwt = [id(), btoa(JSON.stringify({ session_id: actor.p_session })), id()].join(".");
  const fileId = "mock-" + id();
  const meta = { fileId, bytes: file.size, mime: file.type, sha256: await sha256(jpegBytes) };
  let checks = 0,
    reads = 0,
    revoke = false;
  const route = handler("evidence-content", config, async (url, init) => {
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: actor.p_actor });
    const body = JSON.parse(init.body);
    if (url.endsWith("/mock_file")) {
      reads++;
      return Response.json({ data: jpegBytes.toString("base64") });
    }
    checks++;
    assert.equal(body.p_actor, actor.p_actor);
    assert.equal(body.p_session, actor.p_session);
    if (!body.p_photo)
      return Response.json({ photos: [{ photoId }], syncStatus: "pending", fileId });
    if (body.p_photo !== photoId || body.p_inspection !== draftId || (revoke && reads === 2))
      return Response.json({ code: "42501", message: fileId }, { status: 403 });
    return Response.json(meta);
  });
  const get = (query, auth = true) =>
    route(
      new Request(config.url + "/?inspectionId=" + draftId + "&" + query, {
        headers: auth ? { authorization: "Bearer " + jwt } : {},
      }),
    );
  assert.equal((await get("list=true", false)).status, 401);
  assert.equal((await get("list=true&photoId=" + photoId)).status, 422);
  assert.equal(checks, 0);
  const list = await get("list=true");
  assert.deepEqual(await list.json(), {
    photos: [{ photoId }],
    syncStatus: "pending",
    mode: "mock",
  });
  const denied = await get("photoId=" + id());
  assert.equal(denied.status, 403);
  assert.ok(!(await denied.text()).includes(fileId));
  assert.equal(reads, 0);
  const response = await get("photoId=" + photoId);
  assert.equal(response.status, 200);
  assert.equal(checks, 4);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("content-type"), file.type);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), jpegBytes);
  revoke = true;
  assert.equal((await get("photoId=" + photoId)).status, 403);
});
test("T13–15 demo limits, item scope, locked evidence and all response rows survive a submission replay", async () => {
  const data = sampleDirectory(),
    store = sampleStore(data);
  const { api } = sampleInspections(data, store, "supervisor");
  const senior = sampleInspections(data, store, "senior").api;
  const v = (await api.today(0)).find((x) => !x.inspectionId);
  const draft = await api.create(v.id, id());
  const { template } = await api.detail(draft);
  await assert.rejects(api.evidence.upload(draft, photoId, id(), file));
  await api.evidence.upload(draft, photoId, template.items[0].id, file);
  await api.evidence.upload(draft, photoId, template.items[0].id, file);
  await assert.rejects(api.evidence.upload(draft, photoId, null, file));
  await assert.rejects(senior.evidence.content(draft, photoId));
  const extra = Array.from({ length: 4 }, id);
  for (const x of extra) await api.evidence.upload(draft, x, null, file);
  await assert.rejects(api.evidence.upload(draft, id(), null, file));
  for (const x of extra) await api.evidence.remove(draft, x);
  await api.save({
    id: draft,
    expectedVersion: 1,
    header: {
      driverId: data.drivers[0].id,
      attested: true,
      additionalRemarks: "=1+2",
      mileageKm: 0,
    },
    answers: template.items.map((k) => ({ itemId: k.id, answer: "ok", remarks: "" })),
  });
  const receipt = await api.submit(draft, 2);
  assert.deepEqual(await api.submit(draft, 2), receipt);
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(api.evidence.remove(draft, photoId));
  assert.equal((await senior.evidence.content(draft, photoId)).size, file.size);
  assert.equal((await senior.evidence.list(draft)).syncStatus, "synced");
  const rows = [...store.media.sheets.cells.values()].filter((row) => row.includes(draft));
  assert.equal(rows.length, 29);
  assert.equal(rows.find((row) => row[0] === photoId)[3], template.items[0].code);
});
test("T14 recovery verifies previously uploaded bytes after the local file is lost and never creates a new file", async () => {
  const ids = { draftId, photoId };
  const existing = {
    fileId: id(),
    lease: id(),
    sha256: await sha256(jpegBytes),
    bytes: file.size,
    mime: file.type,
    itemId: null,
  };
  const actions = [];
  const rpc = async (_, { p_action, p_body }) => {
    actions.push(p_action);
    assert.equal(p_body.photoId, photoId);
    if (p_action === "recover") return existing;
    assert.equal(p_body.lease, existing.lease);
    return {};
  };
  const retry = (bytes) =>
    recoverEvidence(
      rpc,
      {
        get(key) {
          assert.equal(key, existing.fileId);
          return bytes;
        },
      },
      actor,
      ids,
      "mock",
    );
  await assert.rejects(retry(null), /HASH_MISMATCH/);
  assert.equal((await retry(jpegBytes)).hash, existing.sha256);
  assert.deepEqual(actions, ["recover", "fail", "recover", "complete"]);
});
test("T13 upload preflight authorizes the draft before decoding and persists only authenticated metadata", async () => {
  const config = {
    url: "http://127.0.0.1:54321",
    anon: id(),
    service: id(),
    origins: [],
    mode: "mock",
  };
  const jwt = [id(), btoa(JSON.stringify({ session_id: actor.p_session })), id()].join(".");
  let authorized = false,
    stored = null,
    bound = null;
  const actions = [];
  const route = handler("upload-evidence", config, async (url, init) => {
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: actor.p_actor });
    const body = JSON.parse(init.body);
    if (url.endsWith("/mock_file")) {
      assert.equal(body.p_id, bound);
      stored ??= body.p_payload;
      return Response.json({ data: stored });
    }
    assert.equal(body.p_actor, actor.p_actor);
    assert.equal(body.p_session, actor.p_session);
    assert.equal(body.p_body.draftId, draftId);
    assert.ok(!("file" in body.p_body));
    actions.push(body.p_action);
    if (!authorized) return Response.json({ code: "42501" }, { status: 403 });
    if (body.p_action === "bind") bound = body.p_body.fileId;
    return Response.json({ fileId: bound, lease: id() });
  });
  const run = (blob) => {
    const form = new FormData();
    form.set("file", blob);
    form.set("draftId", draftId);
    form.set("photoId", photoId);
    return route(
      new Request(config.url, {
        method: "POST",
        headers: { authorization: "Bearer " + jwt },
        body: form,
      }),
    );
  };
  const bad = new Blob(["invalid"], { type: "image/jpeg" });
  assert.equal((await run(bad)).status, 403);
  authorized = true;
  assert.equal((await run(bad)).status, 422);
  const result = await run(file);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {
    photoId,
    hash: await sha256(jpegBytes),
    status: "ready",
  });
  assert.deepEqual(actions, ["preflight", "preflight", "preflight", "reserve", "bind", "complete"]);
  assert.equal(stored, jpegBytes.toString("base64"));
});
