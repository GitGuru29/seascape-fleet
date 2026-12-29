import { z } from "zod";
export const maxPhotos = 5;
export const maxBytes = 2097152;
const metadata = z.object({
  photoId: z.uuid(),
  itemId: z.uuid().nullable(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  status: z.enum(["ready", "reserved", "failed"]),
  mime: z.enum(["image/jpeg", "image/png"]),
  bytes: z.int().positive().max(maxBytes),
});
const listing = z.object({
  photos: z.array(metadata).max(maxPhotos),
  mode: z.enum(["mock", "google"]),
  syncStatus: z.enum(["none", "pending", "synced", "attention"]),
});
export type Photo = z.infer<typeof metadata>;
export type Listing = z.infer<typeof listing>;
export interface Evidence {
  list: (inspectionId: string) => Promise<Listing>;
  upload: (draftId: string, photoId: string, itemId: string | null, file: Blob) => Promise<void>;
  verify: (draftId: string, photoId: string) => Promise<void>;
  remove: (draftId: string, photoId: string) => Promise<void>;
  content: (inspectionId: string, photoId: string) => Promise<Blob>;
}
export async function hash(blob: Blob) {
  const bytes = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, "0")).join("");
}
export function remoteEvidence(
  request: (path: string, body?: unknown, method?: string) => Promise<unknown>,
): Evidence {
  const get = (id: string) => "/functions/v1/evidence-content?inspectionId=" + z.uuid().parse(id);
  const endpoint = "/functions/v1/upload-evidence";
  return {
    async list(id) {
      return listing.parse(await request(get(id) + "&list=true"));
    },
    async content(id, photoId) {
      const value = await request(get(id) + "&photoId=" + z.uuid().parse(photoId));
      if (
        !(value instanceof Blob) ||
        !["image/jpeg", "image/png"].includes(value.type) ||
        value.size > maxBytes
      )
        throw new Error("Image unavailable.");
      return value;
    },
    async upload(draftId, photoId, itemId, file) {
      const form = new FormData();
      form.set("draftId", draftId);
      form.set("photoId", photoId);
      if (itemId) form.set("itemId", itemId);
      form.set("file", file, "evidence.jpg");
      const saved = z
        .object({ photoId: z.uuid(), hash: z.string(), status: z.literal("ready") })
        .parse(await request(endpoint, form));
      if (saved.photoId !== photoId || saved.hash !== (await hash(file)))
        throw new Error("Photo verification failed.");
    },
    async verify(draftId, photoId) {
      z.object({ photoId: z.literal(photoId), status: z.literal("ready") }).parse(
        await request(endpoint, { action: "verify", draftId, photoId }),
      );
    },
    async remove(draftId, photoId) {
      z.object({ removed: z.literal(true) }).parse(
        await request(endpoint, { draftId, photoId }, "DELETE"),
      );
    },
  };
}
