import test from "node:test";
import assert from "node:assert/strict";
import { sampleDirectory } from "../../src/features/administration/demo.ts";
import { sampleInspections, sampleStore } from "../../src/features/inspections/demo.ts";
import { choiceLabels, record, problems, type Save } from "../../src/features/inspections/model.ts";
import { changeDemo } from "../../src/features/administration/demo.ts";
import { colomboDay } from "../../src/lib/dates.ts";
import { save, correct, publish } from "../../supabase/functions/_shared/inspections.ts";
import { remoteInspections } from "../../src/features/inspections/remote.ts";

const uuid = () => crypto.randomUUID();
async function setup() {
  const data = sampleDirectory();
  const store = sampleStore(data);
  const { api } = sampleInspections(data, store, "supervisor");
  const v = (await api.today(0)).find((x) => !x.inspectionId)!;
  const id = await api.create(v.id, uuid());
  const draft = await api.detail(id);
  const payload: Save = {
    id,
    expectedVersion: 1,
    header: {
      driverId: data.drivers[0]!.id,
      mileageKm: 0,
      attested: true,
      additionalRemarks: "පරීක්ෂාව",
    },
    answers: draft.template.items.map((item, n) => ({
      itemId: item.id,
      answer: n === 0 ? "defect" : n === 2 ? "na" : "ok",
      remarks: n === 0 ? "Test dent" : "",
    })),
  };
  const senior = sampleInspections(data, store, "senior").api;
  return { api, v, id, draft, payload, data, store, senior };
}
test("T04/T07 empty draft, replayed creation, scoped driver and incomplete form", async () => {
  const { api, id, v, draft, payload, data, store, senior } = await setup();
  assert.equal(draft.template.items.length, 27);
  assert.equal(draft.answers.length, 0);
  assert.equal(await api.create(v.id, id), id);
  assert.equal(store.records.filter((x) => x.id === id).length, 1);
  await assert.rejects(senior.detail(id));
  await assert.rejects(api.save({ ...payload, header: { ...payload.header, driverId: uuid() } }));
  const invalid = structuredClone(payload);
  invalid.answers[0]!.itemId = uuid();
  await assert.rejects(api.save(invalid));
  assert.equal((await api.detail(id)).version, 1);
  await api.save({ ...payload, answers: payload.answers.slice(1) });
  await assert.rejects(api.submit(id, 2));
  const pending = await api.detail(id);
  assert.equal(pending.reference, null);
  assert.equal(pending.answers.length, 26);
  await api.save({ ...payload, expectedVersion: 2, answers: [] });
  assert.equal((await api.detail(id)).answers.length, 0);
  data.assignments.find((a) => a.vehicle_id === v.id)!.cancelled_at = new Date().toISOString();
  const revoked = sampleInspections(data, store, "supervisor").api;
  await assert.rejects(revoked.detail(id));
  await assert.rejects(revoked.submit(id, 3));
  await assert.rejects(revoked.save({ ...payload, expectedVersion: 3 }));
});
test("T07/T08 template rules, strict payloads, remarks and sign-off", async () => {
  const { payload, draft, api, id } = await setup();
  const answers = payload.answers;
  const items = draft.template.items;
  items[0]!.photoRequired = true;
  items[2]!.allowNa = false;
  const issues = problems(items, payload.header, answers, true);
  assert.deepEqual(
    issues.map((i) => i.target),
    [items[0]?.id, items[2]?.id],
  );
  for (const invalid of [
    { ...payload, reference: "override" },
    { ...payload, answers: [...answers, answers[0]] },
    { ...payload, header: { ...payload.header, mileageKm: -1 } },
    { ...payload, answers: [{ ...answers[0], remarks: "  " }] },
    { ...payload, answers: [{ ...answers[0], answer: "critical" }] },
    { ...payload, header: { ...payload.header, additionalRemarks: "a".repeat(4001) } },
  ]) {
    assert.equal(save.safeParse(invalid).success, false);
  }
  await api.save({ ...payload, header: { ...payload.header, attested: false } });
  await assert.rejects(api.submit(id, 2));
  assert.equal((await api.detail(id)).state, "draft");
});
test("T09 same save can be retried, stale edits and changed inputs cannot overwrite", async () => {
  const { payload, api, id } = await setup();
  const saved = await api.save(payload);
  assert.deepEqual(await api.save(payload), saved);
  await assert.rejects(api.save({ ...payload, answers: [] }), /changed/);
  await assert.rejects(api.submit(id, 1), /changed/);
  assert.equal((await api.detail(id)).answers.length, 27);
});
test("T10/T11/T12 same draft returns one receipt, competing draft cannot submit", async () => {
  const { api, id, v, payload, store } = await setup();
  const second = await api.create(v.id, uuid());
  await api.save(payload);
  await api.save({ ...payload, id: second });
  const [a, b] = await Promise.all([api.submit(id, 2), api.submit(id, 2)]);
  assert.deepEqual(a, b);
  assert.deepEqual(await api.submit(id, 2), a);
  await assert.rejects(api.submit(second, 2), /already exists/);
  await assert.rejects(api.create(v.id, uuid()), /already exists/);
  assert.equal(
    store.records.filter((x) => x.vehicleId === v.id && x.state === "submitted").length,
    1,
  );
  assert.equal((await api.detail(id)).defects.length, 1);
  assert.equal((await api.today(0)).find((x) => x.id === v.id)?.inspectionId, id);
  assert.equal(
    (await api.history({ date: "", vehicle: v.registration, page: 0 }))[0]?.reference,
    a.reference,
  );
});
test("T16/T18/T19 immutable record, scoped state changes and reasoned corrections", async () => {
  const { api, id, payload, senior, store, data } = await setup();
  await api.save(payload);
  await api.submit(id, 2);
  const original = record.parse(await senior.detail(id));
  assert.equal(original.mileageKm, 0);
  await assert.rejects(api.save({ ...payload, expectedVersion: 2, answers: [] }));
  const update = {
    defectId: original.defects[0]!.id,
    newState: "under_review" as const,
    note: "Check panel",
    idempotencyKey: uuid(),
  };
  await assert.rejects(api.review(update));
  await assert.rejects(senior.review({ ...update, newState: "closed" }));
  const junior = sampleInspections(data, store, "junior").api;
  await junior.review(update);
  await junior.review(update);
  await assert.rejects(junior.review({ ...update, note: "changed" }));
  await senior.review({ ...update, newState: "resolved", idempotencyKey: uuid() });
  await senior.review({ ...update, newState: "closed", idempotencyKey: uuid() });
  data.profiles.find((x) => x.role === "junior")!.site_memberships = [];
  await assert.rejects(junior.detail(id));
  await assert.rejects(junior.review(update));
  const correction = {
    inspectionId: id,
    reason: "Clarify location",
    correction: { additionalRemarks: "Test detail" },
    idempotencyKey: uuid(),
  };
  assert.equal(correct.safeParse({ ...correction, correction: { state: "draft" } }).success, false);
  await assert.rejects(api.correct(correction));
  await assert.rejects(sampleInspections(data, store, "admin").api.correct(correction));
  await senior.correct(correction);
  await senior.correct(correction);
  const read = await api.detail(id);
  assert.equal(read.corrections.length, 1);
  assert.equal(read.corrections[0]?.reason, correction.reason);
  assert.deepEqual(read.answers, original.answers);
  assert.equal(read.additionalRemarks, "පරීක්ෂාව");
  assert.equal(read.defects[0]?.events.length, 3);
  assert.equal(read.defects[0]?.state, "closed");
});
test("T17 new versions are validated and old copies cannot modify stored wording", async () => {
  const { draft, id, api } = await setup();
  draft.template.items[0]!.label = "Changed";
  assert.equal((await api.detail(id)).template.items[0]?.label, "Exterior");
  const template = {
    category: "road",
    code: "demo-road",
    basedOnVersion: 1,
    title: "Revised",
    items: [
      {
        code: "gen.exterior",
        section: "General",
        labelEn: "Body",
        labelSi: null,
        required: true,
        allowNa: false,
        photoRequiredOnDefect: true,
      },
    ],
  };
  assert.ok(publish.safeParse(template).success);
  assert.ok(!publish.safeParse({ ...template, category: "loader" }).success);
  assert.ok(
    !publish.safeParse({ ...template, items: [...template.items, ...template.items] }).success,
  );
});
test("REST reads use bounded queries and history, saved data and receipt are parsed", async () => {
  const { api, payload, id } = await setup();
  const calls: string[] = [];
  const remote = remoteInspections(async (path, body, method) => {
    calls.push(path);
    if (path.startsWith("/rest/v1/inspections?")) {
      assert.ok(!path.includes("inspection_photos"));
      return [await api.detail(id)];
    }
    assert.ok(path.startsWith("/functions/v1/"));
    if (method === "PATCH") return api.save(save.parse(body));
    return api.submit(id, 2);
  }, "supervisor");
  assert.equal((await remote.detail(id)).template.items.length, 27);
  assert.equal((await remote.save(payload)).draftVersion, 2);
  assert.equal((await remote.submit(id, 2)).id, id);
  const rows = await remote.history({ page: 2, vehicle: "DEMO&order=desc", date: "2026-12-29" });
  assert.equal(rows[0]?.state, "submitted");
  assert.ok(calls.at(-1)?.includes("&offset=50&"));
  assert.ok(calls.at(-1)?.includes("%26ORDER%3DDESC"));
});

test("forklift and loader provisional checklists bind by asset type with inverted polarity support", async () => {
  const today = colomboDay(new Date());
  const baseData = sampleDirectory();
  const admin = baseData.profiles.find((p) => p.role === "admin")!;
  const supervisor = baseData.profiles.find((p) => p.role === "supervisor")!;
  const siteId = baseData.sites[0]!.id;
  const dates = { active: true, activeFrom: today, activeUntil: null };
  let data = changeDemo(baseData, admin, {
    idempotencyKey: uuid(),
    action: "create",
    entity: "vehicles",
    data: {
      ...dates,
      siteId,
      registration: null,
      fleetCode: "SYN-F-99",
      serialNo: "SER-9999",
      yearOfManufacture: 2025,
      assetType: "forklift",
      identifierStatus: "serial_only",
    },
  });
  const forkliftRow = data.vehicles.find((v) => v.fleet_code === "SYN-F-99")!;
  data = changeDemo(data, admin, {
    idempotencyKey: uuid(),
    action: "create",
    entity: "vehicles",
    data: {
      ...dates,
      siteId,
      registration: "SYN-LD-99",
      fleetCode: "SYN-L-99",
      yearOfManufacture: 2024,
      assetType: "loader",
      identifierStatus: "verified",
    },
  });
  const loaderRow = data.vehicles.find((v) => v.fleet_code === "SYN-L-99")!;
  for (const vehicleId of [forkliftRow.id, loaderRow.id]) {
    data = changeDemo(data, admin, {
      idempotencyKey: uuid(),
      action: "create",
      entity: "assignments",
      data: { vehicleId, supervisorId: supervisor.id, validFrom: today, validUntil: null },
    });
  }

  const store = sampleStore(data);
  const { api } = sampleInspections(data, store, "supervisor");
  const flDraftId = await api.create(forkliftRow.id, uuid());
  const flDraft = await api.detail(flDraftId);
  assert.equal(flDraft.template.items.length, 31);
  assert.equal(flDraft.template.answerStyle, "good_bad_na");
  assert.equal(flDraft.template.meterType, "hours");
  assert.deepEqual(choiceLabels("good_bad_na"), { ok: "Good", defect: "Bad", na: "N/A" });
  await api.save({
    id: flDraftId,
    expectedVersion: 1,
    header: {
      driverId: data.drivers[0]!.id,
      mileageKm: null,
      additionalRemarks: "",
      attested: true,
      shift: "night",
      meterHours: 245.5,
      fuelLevel: 3,
      technicianName: "Tech Demo",
    },
    answers: flDraft.template.items.map((k) => ({ itemId: k.id, answer: "ok", remarks: "" })),
  });
  const flReceipt = await api.submit(flDraftId, 2);
  assert.ok(flReceipt.reference);
  const flSaved = await api.detail(flDraftId);
  assert.equal(flSaved.shift, "night");
  assert.equal(flSaved.meterHours, 245.5);
  assert.equal(flSaved.fuelLevel, 3);
  assert.equal(flSaved.technicianName, "Tech Demo");

  const ldDraftId = await api.create(loaderRow.id, uuid());
  const ldDraft = await api.detail(ldDraftId);
  assert.equal(ldDraft.template.items.length, 14);
  assert.equal(ldDraft.template.answerStyle, "yes_no_na");
  const noiseItem = ldDraft.template.items.find((k) => k.code === "eq.unusual_noises")!;
  assert.equal(noiseItem.invertPolarity, true);
  assert.deepEqual(choiceLabels("yes_no_na", false), {
    ok: "Yes (Y)",
    defect: "No (N)",
    na: "N/A",
  });
  assert.deepEqual(choiceLabels("yes_no_na", true), {
    ok: "No (N)",
    defect: "Yes (Y)",
    na: "N/A",
  });
});
