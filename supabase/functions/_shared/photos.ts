import { z } from "zod";
import { Buffer } from "node:buffer";
import { decode } from "jpeg-js";
import { ProviderError, type Rpc } from "./mirror.ts";
export const maxBytes = 2 * 1024 * 1024;
export class BadPhoto extends Error {}
export type Upload = {
  draftId: string;
  photoId: string;
  itemId: string | null;
  file: Blob;
};
export type Reservation = {
  fileId: string;
  photoId: string;
  draftId: string;
  itemId: string | null;
  date: string;
  vehicleId: string;
  mime: string;
  bytes: number;
  sha256: string;
};
export interface Drive {
  generate: () => Promise<string>;
  put: (r: Reservation, bytes: Uint8Array) => Promise<void>;
  get: (id: string, expected: Reservation) => Promise<Uint8Array | null>;
}
export function mockDrive(rpc: Rpc): Drive {
  return {
    generate() {
      return Promise.resolve("mock-" + crypto.randomUUID());
    },
    async put(r, bytes) {
      await rpc("mock_file", {
        p_id: r.fileId,
        p_payload: Buffer.from(bytes).toString("base64"),
      });
    },
    async get(id) {
      const { data } = await rpc("mock_file", { p_id: id, p_payload: null });
      return data ? new Uint8Array(Buffer.from(String(data), "base64")) : null;
    },
  };
}
export async function sha256(bytes: Uint8Array) {
  return Buffer.from(
    await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)),
  ).toString("hex");
}
function requireImage(valid: boolean) {
  if (!valid) throw new BadPhoto();
}
function checksum(chunk: Uint8Array) {
  let n = 0xffffffff;
  for (const byte of chunk) {
    n ^= byte;
    for (let i = 0; i < 8; i++) n = n >>> 1 ^ ((n & 1) ? 0xedb88320 : 0);
  }
  return (n ^ 0xffffffff) >>> 0;
}
// Restricted, non-interlaced 8-bit RGB(A) PNG. Check every chunk, inflate
// bounded scanlines, and reject ancillary metadata and trailing content.
async function png(b: Uint8Array) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  requireImage(
    view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a,
  );
  let stride = 0, height = 0, ended = false;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (let offset = 8; offset < b.length;) {
    const size = view.getUint32(offset), end = offset + 8 + size;
    requireImage(
      end + 4 <= b.length &&
        checksum(b.subarray(offset + 4, end)) === view.getUint32(end),
    );
    const name = String.fromCharCode(...b.subarray(offset + 4, offset + 8));
    if (offset === 8) {
      const width = view.getUint32(16);
      height = view.getUint32(20);
      requireImage(
        name === "IHDR" && size === 13 && width > 0 && height > 0 &&
          width <= 4096 && height <= 4096 && width * height <= 4000000 &&
          b[24] === 8 && (b[25] === 2 || b[25] === 6) && !b[26] && !b[27] &&
          !b[28],
      );
      stride = width * (b[25] === 2 ? 3 : 4) + 1;
    } else if (name === "IDAT") {
      requireImage(parts.length < 512);
      parts.push(b.slice(offset + 8, end));
    } else {
      requireImage(name === "IEND" && size === 0 && end + 4 === b.length);
      ended = true;
    }
    offset = end + 4;
  }
  requireImage(ended && parts.length > 0);
  const stream = new Blob(parts).stream().pipeThrough(
    new DecompressionStream("deflate"),
  );
  const reader = stream.getReader();
  let pos = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      requireImage(pos + value.length <= stride * height);
      for (
        let i = (stride - pos % stride) % stride;
        i < value.length;
        i += stride
      ) requireImage(value[i]! <= 4);
      pos += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  requireImage(pos === stride * height);
}
export async function validateImage(file: Blob) {
  requireImage(file.size > 0 && file.size <= maxBytes);
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    if (file.type === "image/png") await png(bytes);
    else {
      requireImage(
        file.type === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216 &&
          bytes[2] === 255 && bytes.at(-2) === 255 && bytes.at(-1) === 217,
      );
      for (let n = 2; n < bytes.length - 2; n++) {
        if (bytes[n] === 255) {
          requireImage(![0xe1, 0xed, 0xfe, 0xd9].includes(bytes[n + 1]!));
        }
      }
      const image = decode(bytes, {
        useTArray: true,
        tolerantDecoding: false,
        maxResolutionInMP: 4,
        maxMemoryUsageInMB: 64,
      });
      requireImage(
        image.width > 0 && image.height > 0 && image.width <= 4096 &&
          image.height <= 4096 &&
          image.data.length === image.width * image.height * 4,
      );
    }
  } catch {
    throw new BadPhoto();
  }
  return bytes;
}
export async function multipart(request: Request): Promise<Upload> {
  const type = request.headers.get("Content-Type") ?? "";
  const limit = maxBytes + 16384;
  if (
    !type.startsWith("multipart/form-data;") || !request.body ||
    Number(request.headers.get("Content-Length")) > limit
  ) throw new BadPhoto();
  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new BadPhoto();
    }
    chunks.push(new Uint8Array(value));
  }
  try {
    const form = await new Response(new Blob(chunks), {
      headers: { "Content-Type": type },
    }).formData();
    const fields = Object.fromEntries(form);
    requireImage(Object.keys(fields).length === Array.from(form.keys()).length);
    const data = z.strictObject({
      draftId: z.uuid(),
      photoId: z.uuid(),
      itemId: z.uuid().optional(),
      file: z.instanceof(Blob),
    }).parse(fields);
    return { ...data, itemId: data.itemId ?? null };
  } catch {
    throw new BadPhoto();
  }
}
export async function verified(drive: Drive, r: Reservation) {
  const bytes = await drive.get(r.fileId, r);
  if (!bytes || bytes.length !== r.bytes || await sha256(bytes) !== r.sha256) {
    throw new ProviderError("HASH_MISMATCH");
  }
  return bytes;
}
export async function recoverEvidence(
  rpc: Rpc,
  drive: Drive,
  actor: { p_actor: string; p_session: string },
  ids: { draftId: string; photoId: string },
  mode: "mock" | "google",
) {
  const op = (action: string, extra: Record<string, unknown> = {}) =>
    rpc("photo_mutate", {
      ...actor,
      p_action: action,
      p_body: { ...ids, mode, ...extra },
    });
  const bound = await op("recover") as unknown as Reservation & {
    lease: string;
  };
  try {
    await verified(drive, { ...bound, ...ids });
    await op("complete", bound);
    return { photoId: ids.photoId, status: "ready", hash: bound.sha256 };
  } catch (e) {
    await op("fail", bound).catch(() => {});
    throw e;
  }
}
export async function uploadEvidence(
  rpc: Rpc,
  drive: Drive,
  actor: { p_actor: string; p_session: string },
  upload: Upload,
  mode: "mock" | "google",
) {
  const { file, ...ids } = upload;
  const bytes = await validateImage(file);
  const metadata = {
    ...ids,
    mode,
    mime: file.type,
    bytes: file.size,
    sha256: await sha256(bytes),
  };
  const op = (action: string, extra: Record<string, unknown> = {}) =>
    rpc("photo_mutate", {
      ...actor,
      p_action: action,
      p_body: { ...metadata, ...extra },
    });
  const reservation = await op("reserve");
  if (reservation.status === "ready") {
    return { photoId: ids.photoId, status: "ready", hash: metadata.sha256 };
  }
  const lease = reservation.lease;
  try {
    const fileId = reservation.fileId ?? await drive.generate();
    const bound = await op("bind", { lease, fileId });
    const r = {
      ...metadata,
      date: String(bound.date),
      vehicleId: String(bound.vehicleId),
      fileId: String(bound.fileId),
    };
    // Drive create is create-only. Conflict and a missing response are both
    // resolved by independently reading the exact previously bound file ID.
    try {
      await drive.put(r, bytes);
    } catch (error) {
      const existing = await drive.get(r.fileId, r);
      if (!existing) throw error;
      if (existing.length !== r.bytes || await sha256(existing) !== r.sha256) {
        throw new ProviderError("HASH_MISMATCH");
      }
      await op("complete", { lease, fileId: r.fileId });
      return { photoId: ids.photoId, status: "ready", hash: r.sha256 };
    }
    await verified(drive, r);
    await op("complete", { lease, fileId: r.fileId });
    return { photoId: ids.photoId, status: "ready", hash: r.sha256 };
  } catch (error) {
    await op("fail", { lease }).catch(() => {});
    throw error;
  }
}
