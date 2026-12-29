import { demoMedia, demoEvidence, queueDemo, filesFor } from "../evidence/demo.ts";
import demo from "../../../docs/demo-road-v1.json" with { type: "json" };
import forkliftDemo from "../../../docs/demo-forklift-v1.json" with { type: "json" };
import loaderDemo from "../../../docs/demo-loader-v1.json" with { type: "json" };
import { colomboDay } from "../../lib/dates.ts";
import { effective, type Directory } from "../administration/records.ts";
import { supervisorFleet } from "../administration/demo.ts";
import { correct, review, save } from "../../../supabase/functions/_shared/inspections.ts";
import {
  InspectionError,
  nextState,
  problems,
  type Entry,
  type Filters,
  type Inspection,
  type Inspections,
  type Role,
} from "./model.ts";
const roadTemplate: Inspection["template"] = {
  code: "demo-road",
  title: "Daily vehicle checklist",
  answerStyle: "ok_defect_na",
  meterType: "km",
  version: 1,
  items: demo.roadChecklist.items.map((item, index) => ({
    id: "20000000-0000-4000-8000-" + String(index + 1).padStart(12, "0"),
    code: item.code,
    section: item.section,
    label: item.labelEn,
    labelSi: null,
    required: true,
    allowNa: true,
    photoRequired: false,
    invertPolarity: false,
    reviewNote: "reviewNote" in item ? item.reviewNote : null,
    position: index + 1,
  })),
};
const forkliftTemplate: Inspection["template"] = {
  code: forkliftDemo.checklist.code,
  title: forkliftDemo.checklist.title,
  answerStyle: "good_bad_na",
  meterType: "hours",
  version: 1,
  items: forkliftDemo.checklist.items.map((item, index) => ({
    id: "21000000-0000-4000-8000-" + String(index + 1).padStart(12, "0"),
    code: item.code,
    section: item.section,
    label: item.labelEn,
    labelSi: item.labelSi,
    required: true,
    allowNa: true,
    photoRequired: false,
    invertPolarity: false,
    reviewNote: "reviewNote" in item ? item.reviewNote : null,
    position: index + 1,
  })),
};
const loaderTemplate: Inspection["template"] = {
  code: loaderDemo.checklist.code,
  title: loaderDemo.checklist.title,
  answerStyle: "yes_no_na",
  meterType: "hours",
  version: 1,
  items: loaderDemo.checklist.items.map((item, index) => ({
    id: "22000000-0000-4000-8000-" + String(index + 1).padStart(12, "0"),
    code: item.code,
    section: item.section,
    label: item.labelEn,
    labelSi: item.labelSi,
    required: true,
    allowNa: true,
    photoRequired: false,
    invertPolarity: "invertPolarity" in item ? Boolean(item.invertPolarity) : false,
    reviewNote: "reviewNote" in item ? item.reviewNote : null,
    position: index + 1,
  })),
};
function templateFor(assetType?: string): Inspection["template"] {
  if (assetType === "forklift") return forkliftTemplate;
  if (assetType === "loader") return loaderTemplate;
  return roadTemplate;
}
const vehicleKey = (row: Directory["vehicles"][number]) =>
  row.registration ?? row.serial_no ?? row.fleet_code ?? "Vehicle";
const day = () => colomboDay(new Date());
const now = () => new Date().toISOString();
function fail(reason: string): never {
  throw new Error(reason);
}
function stale(): never {
  throw new InspectionError(
    "DRAFT_CONFLICT",
    "The saved draft changed. Reload it before continuing.",
  );
}
function occupied(): never {
  throw new InspectionError(
    "ALREADY_INSPECTED",
    "A submission already exists for this vehicle today.",
  );
}
function blank(v: Entry, id: string, siteId: string, assetType?: string): Inspection {
  const tpl = templateFor(assetType);
  return {
    id,
    vehicleId: v.id,
    registration: v.registration,
    site: v.site,
    siteId,
    date: day(),
    supervisor: "Supervisor 01",
    state: "draft",
    version: 1,
    template: tpl,
    answers: [],
    attested: false,
    driver: null,
    driverId: null,
    mileageKm: null,
    shift: "day",
    meterHours: null,
    fuelLevel: null,
    technicianName: null,
    additionalRemarks: "",
    submittedAt: null,
    reference: null,
    updatedAt: now(),
    defects: [],
    corrections: [],
  };
}
// Each instance lasts for one tab's preview. No browser storage, provider or credentials.
export function sampleStore(data: Directory) {
  const records: Inspection[] = [];
  const supervisor = data.profiles.find((p) => p.role === "supervisor")!;
  for (const v of supervisorFleet(data)) {
    if (v.status === "Not started") continue;
    const row = data.vehicles.find((x) => vehicleKey(x) === v.id)!;
    const draft = blank(
      { id: row.id, registration: v.id, site: v.site!, answered: 0, status: "Not started" },
      crypto.randomUUID(),
      row.site_id,
      row.asset_type,
    );
    if (v.status === "Submitted") {
      draft.driverId = data.drivers[0]!.id;
      draft.driver = data.drivers[0]!.display_name;
      draft.answers = draft.template.items.map((k) => ({
        itemId: k.id,
        answer: "ok",
        remarks: "",
      }));
      draft.state = "submitted";
      draft.attested = true;
      draft.reference = "SAMPLE-" + v.id;
      draft.submittedAt = now();
    }
    records.push(draft);
  }
  const media = demoMedia();
  for (const i of records) if (i.state === "submitted") queueDemo(media, i, supervisor.id);
  return {
    media,
    records,
    owner: supervisor.id,
    events: new Map<string, string>(),
    saved: new Map<string, string>(),
  };
}
type Store = ReturnType<typeof sampleStore>;
export function sampleInspections(data: Directory, store: Store, role: Role) {
  const actor = data.profiles.find(
    (p) =>
      p.role === role &&
      p.active &&
      !p.must_change_password &&
      (role !== "supervisor" || p.id === store.owner),
  );
  const current = () =>
    actor ?? fail("This demo account is unavailable. Reload to restore the sample accounts.");
  const fleet = supervisorFleet(data);
  const records = store.records;
  const rowId = (row: Directory["vehicles"][number]) =>
    row.registration ?? row.serial_no ?? row.fleet_code ?? "Vehicle";
  const today = (): Entry[] =>
    fleet.map((v) => {
      const row = data.vehicles.find((x) => rowId(x) === v.id)!;
      const existing = records.filter(
        (x) =>
          x.vehicleId === row.id &&
          x.date === day() &&
          (x.state === "submitted" || x.siteId === row.site_id),
      );
      const entry = existing.find((i) => i.state === "submitted") ?? existing.at(-1);
      return {
        id: row.id,
        registration: v.id,
        site: v.site!,
        ...(entry ? { inspectionId: entry.id } : {}),
        status: entry ? (entry.state === "draft" ? "In progress" : "Submitted") : "Not started",
        answered: entry?.answers.length ?? 0,
      };
    });
  const hasAssignment = (record: Inspection) =>
    fleet.some((v) =>
      data.vehicles.some(
        (row) =>
          rowId(row) === v.id && row.id === record.vehicleId && row.site_id === record.siteId,
      ),
    );
  const scoped = (x: Inspection) =>
    !!actor &&
    (role === "supervisor"
      ? x.state === "submitted" || hasAssignment(x)
      : x.state === "submitted" &&
        (role !== "junior" || actor.site_memberships.some((s) => s.site_id === x.siteId)));
  const get = (id: string) =>
    records.find((i) => i.id === id && scoped(i)) ?? fail("This inspection is unavailable.");
  function owned(id: string) {
    const row = get(id);
    if (role !== "supervisor") fail("Supervisor access required.");
    if (row.state === "draft" && row.date !== day()) fail("This inspection day has ended.");
    return row;
  }
  const drivers = (siteId: string) =>
    data.drivers.filter((d) => d.site_id === siteId && effective(d, day()) === "Active");
  const history = ({ date, vehicle, page }: Filters) =>
    records
      .filter(
        (r) =>
          scoped(r) &&
          r.state === "submitted" &&
          (!date || date === r.date) &&
          (!vehicle.trim() || vehicle.trim().toUpperCase() === r.registration),
      )
      .sort((a, b) => b.submittedAt!.localeCompare(a.submittedAt!) || a.id.localeCompare(b.id))
      .slice(page * 25, page * 25 + 26);
  function replay(key: string, body: unknown) {
    const prev = store.events.get(key);
    if (prev && prev !== JSON.stringify(body)) stale();
    return !!prev;
  }
  const api: Inspections = {
    role,
    evidence: demoEvidence(store.media, get, owned),
    demo: true,
    async today(page) {
      if (current().role !== "supervisor") fail("Supervisor access required.");
      return today().slice(page * 25, page * 25 + 26);
    },
    async history(filters) {
      return structuredClone(history(filters));
    },
    async detail(id) {
      return structuredClone(get(id));
    },
    async drivers(siteId, page) {
      if (
        current().role !== "supervisor" ||
        !data.vehicles.some(
          (row) => row.site_id === siteId && fleet.some((v) => v.id === vehicleKey(row)),
        )
      )
        fail("Driver directory unavailable.");
      return drivers(siteId)
        .slice(page * 100, page * 100 + 100)
        .map((d) => ({ id: d.id, name: d.display_name }));
    },
    async create(vehicleId, id) {
      if (role !== "supervisor") fail("Supervisor access required.");
      if (records.some((i) => i.id === id)) {
        if (owned(id).vehicleId !== vehicleId) stale();
        return id;
      }
      const entry = today().find((v) => v.id === vehicleId) ?? fail("Vehicle unavailable.");
      if (entry.status === "Submitted") occupied();
      const vehicleRow = data.vehicles.find((v) => v.id === vehicleId)!;
      records.push(blank(entry, id, vehicleRow.site_id, vehicleRow.asset_type));
      return id;
    },
    async save(input) {
      const body = save.parse(input);
      const i = owned(body.id);
      if (i.state !== "draft") occupied();
      if (body.expectedVersion !== i.version) {
        if (
          body.expectedVersion + 1 === i.version &&
          store.saved.get(i.id) === JSON.stringify(body)
        )
          return { draftVersion: i.version, updatedAt: i.updatedAt };
        stale();
      }
      const tplItems = i.template.items;
      if (
        body.answers.some((a) => !tplItems.some((k) => k.id === a.itemId)) ||
        problems(tplItems, body.header, body.answers, false).length
      )
        fail("Check the answers.");
      const driver = drivers(i.siteId).find((d) => d.id === body.header.driverId);
      if (body.header.driverId && !driver) fail("Select a driver from this site.");
      Object.assign(i, body.header, {
        answers: body.answers,
        driver: driver?.display_name ?? null,
        version: i.version + 1,
        updatedAt: now(),
      });
      store.saved.set(i.id, JSON.stringify(body));
      return { draftVersion: i.version, updatedAt: i.updatedAt };
    },
    async submit(id, version) {
      const i = owned(id);
      if (i.state === "draft") {
        if (version !== i.version) stale();
        if (
          records.some(
            (x) => x.vehicleId === i.vehicleId && x.date === i.date && x.state === "submitted",
          )
        )
          occupied();
        const driver =
          drivers(i.siteId).find((d) => d.id === i.driverId) ?? fail("Choose an active driver.");
        if (
          problems(
            i.template.items,
            { ...i, additionalRemarks: i.additionalRemarks ?? "" },
            i.answers.map((a) => ({ ...a, remarks: a.remarks ?? "" })),
            true,
            filesFor(store.media, id),
          ).length
        )
          fail("Complete the inspection and confirm it.");
        const defects = i.answers
          .filter((a) => a.answer === "defect")
          .map((a) => ({
            id: crypto.randomUUID(),
            itemId: a.itemId,
            state: "open" as const,
            events: [],
          }));
        Object.assign(i, {
          driver: driver.display_name,
          defects,
          state: "submitted",
          submittedAt: now(),
          reference:
            "DEMO-INS-" +
            day().replaceAll("-", "") +
            "-" +
            (1 + records.filter((x) => x.reference).length),
        });
        queueDemo(store.media, i, store.owner);
      }
      return { id, reference: i.reference!, submittedAt: i.submittedAt!, syncStatus: "demo" };
    },
    async review(input) {
      const body = review.parse(input);
      if (role === "supervisor") fail("Executive access required.");
      const d =
        records
          .filter(scoped)
          .flatMap((i) => i.defects)
          .find((d) => d.id === body.defectId) ?? fail("Defect unavailable.");
      if (replay(body.idempotencyKey, body)) return;
      if (nextState[d.state] !== body.newState) fail("Invalid transition.");
      d.events.push({ state: body.newState, actor: current().id, note: body.note, at: now() });
      d.state = body.newState;
      queueDemo(
        store.media,
        records.find((i) => i.defects.includes(d))!,
        store.owner,
      );
      store.events.set(body.idempotencyKey, JSON.stringify(body));
    },
    async correct(input) {
      const body = correct.parse(input);
      const i = get(body.inspectionId);
      if (role !== "senior" || i.state !== "submitted") fail("Senior access required.");
      if (replay(body.idempotencyKey, body)) return;
      i.corrections.unshift({
        id: crypto.randomUUID(),
        actor: current().id,
        at: now(),
        reason: body.reason,
        correction: body.correction,
      });
      store.events.set(body.idempotencyKey, JSON.stringify(body));
      queueDemo(store.media, i, store.owner);
    },
  };
  const entries = today();
  return {
    api,
    history,
    assigned: fleet.map((v, n) => ({ ...v, ...entries[n], id: v.id, vehicleId: entries[n]!.id })),
  };
}
