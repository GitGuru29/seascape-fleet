import jpeg from "jpeg-js";
import assert from "node:assert/strict";
import { randomUUID as id } from "node:crypto";
import { remoteInspections } from "../../src/features/inspections/remote.ts";

// Exercise the browser's actual PostgREST projections. Each permission assertion
// uses an individually signed-in user, including both concurrent submissions.
export async function checkInspections({
  request,
  create,
  vehicleA,
  vehicleB,
  siteA,
  validFrom,
  sup,
  junior,
  senior,
  run,
}) {
  function client(role, token) {
    return remoteInspections(async (path, body, method) => {
      const r = await request(path, { token, body, method });
      if (r.status !== 200) throw new Error("HTTP " + r.status);
      return r.data;
    }, role);
  }
  const operator = client("supervisor", sup.token);
  const executive = client("senior", senior.token);
  const scoped = client("junior", junior.token);
  const driver = await create("drivers", {
    employeeCode: "TEST-" + run,
    displayName: "Test driver",
    siteId: siteA.id,
    active: true,
    activeFrom: validFrom,
    activeUntil: null,
  });
  assert.ok((await operator.drivers(siteA.id, 0)).some((d) => d.id === driver.id));
  assert.ok((await operator.today(0)).some((v) => v.id === vehicleA.id));
  await assert.rejects(operator.create(vehicleB.id, id()), /HTTP 403/);
  async function completeDraft(vehicleId) {
    const key = id();
    const draft = await operator.create(vehicleId, key);
    assert.equal(await operator.create(vehicleId, key), draft);
    await assert.rejects(executive.detail(draft), /unavailable/);
    const fresh = await operator.detail(draft);
    assert.equal(fresh.template.items.length, 27);
    assert.equal(fresh.answers.length, 0);
    const payload = {
      id: draft,
      expectedVersion: 1,
      header: { driverId: driver.id, mileageKm: 0, attested: true, additionalRemarks: "Fixture" },
      answers: fresh.template.items.map((k, n) => ({
        itemId: k.id,
        answer: n === 0 ? "defect" : "ok",
        remarks: n === 0 ? "Fixture dent" : "",
      })),
    };
    await assert.rejects(operator.submit(draft, 1), /HTTP 422/);
    const revision = await operator.save(payload);
    assert.equal(revision.draftVersion, 2);
    assert.deepEqual(await operator.save(payload), revision);
    await assert.rejects(operator.save({ ...payload, answers: [] }), /HTTP 409/);
    return draft;
  }
  const draft = await completeDraft(vehicleA.id);
  const photoId = id();
  const file = new Blob([jpeg.encode({ width: 4, height: 4, data: Buffer.alloc(64, 128) }).data], {
    type: "image/jpeg",
  });
  const itemId = (await operator.detail(draft)).template.items[0].id;
  await assert.rejects(operator.evidence.upload(draft, id(), id(), file), /HTTP 422/);
  await assert.rejects(
    operator.evidence.upload(draft, id(), null, new Blob(["<svg/>"], { type: "image/jpeg" })),
    /HTTP 422/,
  );
  await operator.evidence.upload(draft, photoId, itemId, file);
  await operator.evidence.upload(draft, photoId, itemId, file);
  assert.equal((await operator.evidence.list(draft)).photos.length, 1);
  await assert.rejects(executive.evidence.list(draft), /HTTP 403/);
  await assert.rejects(scoped.evidence.content(draft, photoId), /HTTP 403/);
  const [a, b] = await Promise.all([operator.submit(draft, 2), operator.submit(draft, 2)]);
  assert.deepEqual(a, b);
  assert.deepEqual(await operator.submit(draft, 2), a);
  assert.match(a.reference, /^INS-\d{8}-\d+$/);
  const listed = await executive.evidence.list(draft);
  assert.equal(listed.photos[0].photoId, photoId);
  assert.equal(listed.photos[0].itemId, itemId);
  assert.deepEqual(
    await (await scoped.evidence.content(draft, photoId)).arrayBuffer(),
    await file.arrayBuffer(),
  );
  await assert.rejects(executive.evidence.content(draft, id()), /HTTP 403/);
  await assert.rejects(operator.evidence.remove(draft, photoId), /HTTP 409/);
  const item = await scoped.detail(draft);
  assert.equal(item.defects.length, 1);
  const review = {
    defectId: item.defects[0].id,
    newState: "under_review",
    note: "Fixture follow-up",
    idempotencyKey: id(),
  };
  await assert.rejects(operator.review(review), /HTTP 403/);
  await scoped.review(review);
  await scoped.review(review);
  const correction = {
    inspectionId: draft,
    reason: "Fixture",
    correction: { additionalRemarks: "Clarified" },
    idempotencyKey: id(),
  };
  await assert.rejects(scoped.correct(correction), /HTTP 403/);
  await executive.correct(correction);
  await executive.correct(correction);
  const result = await operator.detail(draft);
  assert.equal(result.defects[0].events.length, 1);
  assert.equal(result.additionalRemarks, "Fixture");
  assert.equal(result.corrections.length, 1);
  assert.equal(
    (await executive.history({ date: result.date, vehicle: result.registration, page: 0 }))[0]
      ?.reference,
    a.reference,
  );
  for (const method of ["PATCH", "DELETE"]) {
    const denied = await request("/rest/v1/inspections?id=eq." + draft, {
      token: sup.token,
      method,
      ...(method === "PATCH" ? { body: { attested: false } } : {}),
    });
    assert.ok(denied.status === 403 || denied.status === 401);
  }
  // T11 race for a distinct vehicle on the same local date.
  const extra = await create("vehicles", {
    siteId: siteA.id,
    registration: "TEST-RACE-" + run,
    active: true,
    activeFrom: validFrom,
    activeUntil: null,
  });
  const assignment = await create("assignments", {
    vehicleId: extra.id,
    supervisorId: sup.userId,
    validFrom,
    validUntil: null,
  });
  const d1 = await completeDraft(extra.id);
  const d2 = await completeDraft(extra.id);
  const results = await Promise.allSettled([operator.submit(d1, 2), operator.submit(d2, 2)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(results.find((r) => r.status === "rejected").reason.message, /HTTP 409/);
  return assignment;
}
