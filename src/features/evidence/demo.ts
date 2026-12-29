import {
  memorySheets,
  mirror,
  type Row,
  type Tab,
  type Cell,
} from "../../../supabase/functions/_shared/mirror.ts";
import type { Inspection } from "../inspections/model.ts";
import { hash, maxBytes, maxPhotos, type Photo, type Evidence, type Listing } from "./api.ts";
type Entry = { inspectionId: string; info: Photo; blob: Blob };
export function demoMedia() {
  return {
    files: new Map<string, Entry>(),
    removed: new Set<string>(),
    sheets: memorySheets(),
    locations: new Map<string, number>(),
    counters: new Map<string, number>(),
    status: new Map<string, Listing["syncStatus"]>(),
  };
}
type Store = ReturnType<typeof demoMedia>;
export function filesFor(store: Store, id: string) {
  return [...store.files.values()].filter((x) => x.inspectionId === id).map((x) => x.info);
}
export function demoEvidence(
  store: Store,
  get: (id: string) => Inspection,
  owned: (id: string) => Inspection,
): Evidence {
  const draft = (id: string) => {
    const i = owned(id);
    if (i.state !== "draft") throw new Error("Submitted evidence is locked.");
    return i;
  };
  return {
    async list(id) {
      const i = get(id);
      return {
        mode: "mock",
        photos: structuredClone(filesFor(store, id)),
        syncStatus: store.status.get(id) ?? (i.state === "submitted" ? "pending" : "none"),
      };
    },
    async upload(id, photoId, itemId, file) {
      const mime = file.type;
      if (file.size < 1 || file.size > maxBytes || (mime !== "image/jpeg" && mime !== "image/png"))
        throw new Error("Use a JPEG or PNG up to 2 MiB.");
      const sha256 = await hash(file);
      const i = draft(id);
      if (itemId && !i.template.items.some((k) => k.id === itemId))
        throw new Error("Unknown checklist item.");
      const existing = store.files.get(photoId);
      if (
        existing &&
        existing.inspectionId === id &&
        existing.info.sha256 === sha256 &&
        existing.info.itemId === itemId
      )
        return;
      if (existing || store.removed.has(photoId))
        throw new Error("Photo changed. Choose it again.");
      if (filesFor(store, id).length >= maxPhotos)
        throw new Error("The five-photo limit was reached.");
      store.files.set(photoId, {
        inspectionId: id,
        blob: file,
        info: { photoId, itemId, mime, sha256, bytes: file.size, status: "ready" },
      });
    },
    async verify(id, photoId) {
      draft(id);
      await this.content(id, photoId);
    },
    async remove(id, photoId) {
      draft(id);
      const x = store.files.get(photoId);
      if (x && x.inspectionId !== id) throw new Error("Photo unavailable.");
      store.files.delete(photoId);
      store.removed.add(photoId);
    },
    async content(id, photoId) {
      get(id);
      const x = store.files.get(photoId);
      if (!x || x.inspectionId !== id || (await hash(x.blob)) !== x.info.sha256)
        throw new Error("Photo unavailable.");
      return x.blob;
    },
  };
}
// The file-openable preview exercises the same fixed-range comparison, entirely in memory.
export function queueDemo(store: Store, i: Inspection, supervisor: string) {
  const rows: Row[] = [];
  const book = i.date.slice(0, 4);
  const add = (tab: Tab, values: Cell[]) => {
    const group = book + "/" + tab;
    const key = group + "/" + String(values[0]);
    let row = store.locations.get(key);
    if (!row) {
      row = store.counters.get(group) ?? 2;
      store.locations.set(key, row);
      store.counters.set(group, row + 1);
    }
    rows.push({ tab, row, values });
  };
  add("Inspections", [
    i.id,
    i.reference!,
    i.date,
    i.submittedAt!,
    i.vehicleId,
    i.registration,
    i.site,
    supervisor,
    i.supervisor,
    i.driver ?? "",
    i.mileageKm ?? "",
    "demo-road",
    i.template.version,
    i.defects.length ? "Defects recorded" : "No defects recorded",
    i.defects.length,
    i.additionalRemarks ?? "",
    i.attested,
  ]);
  for (const item of i.template.items) {
    const a = i.answers.find((x) => x.itemId === item.id);
    if (a)
      add("Checklist Responses", [
        i.id + ":" + item.code,
        i.id,
        i.reference!,
        item.code,
        item.section,
        item.label,
        a.answer,
        a.remarks ?? "",
      ]);
  }
  const code = (id: string | null) => i.template.items.find((k) => k.id === id)?.code ?? "";
  for (const p of filesFor(store, i.id))
    add("Evidence", [p.photoId, i.id, i.reference!, code(p.itemId), p.mime, p.bytes, p.sha256]);
  for (const d of i.defects)
    for (const e of d.events)
      add("Defect Events", [
        d.id + ":" + e.state,
        d.id,
        i.id,
        code(d.itemId),
        e.state,
        e.actor,
        e.note,
        e.at,
      ]);
  for (const c of i.corrections)
    add("Corrections", [c.id, i.id, c.reason, c.correction.additionalRemarks, c.actor, c.at]);
  store.status.set(i.id, "pending");
  queueMicrotask(async () => {
    try {
      for (let n = 0; n < rows.length; n += 100)
        await mirror(store.sheets.sheets, book, rows.slice(n, n + 100));
      store.status.set(i.id, "synced");
    } catch {
      store.status.set(i.id, "attention");
    }
  });
}
