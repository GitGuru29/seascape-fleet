import {
  type Cell,
  columns,
  type Json,
  ProviderError,
  type Row,
  type Rpc,
  type Sheets,
} from "./mirror.ts";
import type { Drive } from "./photos.ts";
export const scope = "https://www.googleapis.com/auth/drive.file";
export const folderMime = "application/vnd.google-apps.folder";
export const workbookMime = "application/vnd.google-apps.spreadsheet";
export const tokenUrl = "https://oauth2.googleapis.com/token";
const base = {
  drive: "https://www.googleapis.com/drive/v3/",
  upload: "https://www.googleapis.com/upload/drive/v3/",
  sheets: "https://sheets.googleapis.com/v4/spreadsheets/",
};
export type GoogleSecrets = {
  clientId: string;
  clientSecret: string;
  refresh: string;
  owner: string;
  root: string;
};
type Send = (url: string, options: RequestInit) => Promise<Response>;
export function providerFailure(response: Response) {
  const raw = response.headers.get("Retry-After") ?? "0";
  const wait = /^\d+$/.test(raw)
    ? Number(raw)
    : Math.ceil((Date.parse(raw) - Date.now()) / 1000);
  const status = response.status;
  if (status === 429 || status >= 500 || status === 408) {
    return new ProviderError(
      status === 429 ? "QUOTA" : "TEMPORARY",
      true,
      Math.max(0, Math.min(86400, wait || 0)),
    );
  }
  if (status === 401) return new ProviderError("RECONNECT");
  if (status === 409) return new ProviderError("EXISTS");
  if (status === 404) return new ProviderError("MISSING");
  return new ProviderError(status === 403 ? "PERMISSION" : "BAD_REQUEST");
}
function fileId(value: string) {
  if (!/^[\w-]{5,200}$/.test(value)) throw new ProviderError("SETUP_REQUIRED");
  return value;
}
export function googleClient(secrets: GoogleSecrets, send: Send = fetch) {
  let token = "", expiry = 0;
  async function refresh() {
    if (
      !secrets.clientId || !secrets.clientSecret || !secrets.refresh ||
      !secrets.owner
    ) throw new ProviderError("SETUP_REQUIRED");
    const response = await send(tokenUrl, {
      method: "POST",
      body: new URLSearchParams({
        client_id: secrets.clientId,
        client_secret: secrets.clientSecret,
        refresh_token: secrets.refresh,
        grant_type: "refresh_token",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    const value = await response.json().catch(() => ({}));
    if (value.error === "invalid_grant") throw new ProviderError("RECONNECT");
    if (!response.ok) throw providerFailure(response);
    if (
      typeof value.access_token !== "string" || !value.access_token ||
      (value.scope && value.scope !== scope)
    ) throw new ProviderError("RECONNECT");
    token = value.access_token;
    expiry = Date.now() + (Number(value.expires_in || 3600) - 90) * 1000;
  }
  async function request(
    api: keyof typeof base,
    path: string,
    init: RequestInit = {},
  ) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!token || Date.now() >= expiry) await refresh();
      const headers = new Headers(init.headers);
      headers.set("Authorization", "Bearer " + token);
      const r = await send(base[api] + path, {
        ...init,
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      });
      if (r.ok) return r;
      if (r.status !== 401 || attempt === 1) throw providerFailure(r);
      token = "";
    }
    throw new ProviderError("RECONNECT");
  }
  async function json(api: "drive" | "sheets", path: string, body?: Json) {
    const r = await request(
      api,
      path,
      body
        ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
        : {},
    );
    return await r.json();
  }
  async function owner() {
    const about = await json(
      "drive",
      "about?fields=user(emailAddress),storageQuota",
    );
    if (
      about.user?.emailAddress?.toLowerCase() !==
        secrets.owner.trim().toLowerCase()
    ) throw new ProviderError("WRONG_OWNER");
    return about.storageQuota;
  }
  async function check(id: string, mime?: string, parent?: string) {
    const f = await json(
      "drive",
      "files/" + fileId(id) +
        "?fields=id,name,parents,trashed,ownedByMe,shared,mimeType,owners(emailAddress),size,appProperties",
    );
    if (
      f.trashed || f.shared !== false || !f.ownedByMe ||
      f.owners?.[0]?.emailAddress?.toLowerCase() !==
        secrets.owner.trim().toLowerCase() ||
      (mime && mime !== f.mimeType) || (parent && !f.parents?.includes(parent))
    ) throw new ProviderError("PRIVATE_ACCESS");
    return f;
  }
  async function generate() {
    return fileId(
      (await json("drive", "files/generateIds?count=1&space=drive")).ids[0],
    );
  }
  return { request, json, owner, check, generate, root: secrets.root };
}
export type GoogleClient = ReturnType<typeof googleClient>;
export function driveAdapter(g: GoogleClient, rpc: Rpc): Drive {
  async function folder(parent: string, name: string) {
    const lookup = (proposed: string | null) =>
      rpc("drive_folder", {
        p_parent: parent,
        p_name: name,
        p_proposed: proposed,
      });
    const row = await lookup(null);
    const id = fileId(String(row.id ?? (await lookup(await g.generate())).id));
    if (!row.id) {
      try {
        await g.json("drive", "files?fields=id", {
          id,
          name,
          parents: [parent],
          mimeType: folderMime,
        });
      } catch (e) {
        if (!(e instanceof ProviderError && e.code === "EXISTS")) throw e;
      }
    }
    try {
      await g.check(id, folderMime, parent);
    } catch (e) {
      if (!(e instanceof ProviderError && e.code === "MISSING" && row.id)) {
        throw e;
      }
      await g.json("drive", "files?fields=id", {
        id,
        name,
        parents: [parent],
        mimeType: folderMime,
      });
      await g.check(id, folderMime, parent);
    }
    return id;
  }
  return {
    generate: g.generate,
    async put(r, bytes) {
      let parent = fileId(g.root);
      await g.check(parent, folderMime);
      for (
        const name of [
          "Evidence",
          r.date.slice(0, 4),
          r.date.slice(5, 7),
          r.vehicleId,
          r.draftId,
        ]
      ) parent = await folder(parent, name);
      const boundary = "fleet_" + crypto.randomUUID();
      const meta = {
        id: fileId(r.fileId),
        name: r.photoId + (r.mime === "image/jpeg" ? ".jpg" : ".png"),
        mimeType: r.mime,
        parents: [parent],
        appProperties: { photo_id: r.photoId, inspection_id: r.draftId },
      };
      const body = new Blob([
        "--" + boundary +
        "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n",
        JSON.stringify(meta),
        "\r\n--" + boundary + "\r\nContent-Type: " + r.mime + "\r\n\r\n",
        new Uint8Array(bytes),
        "\r\n--" + boundary + "--\r\n",
      ]);
      await g.request("upload", "files?uploadType=multipart&fields=id", {
        method: "POST",
        headers: { "Content-Type": "multipart/related; boundary=" + boundary },
        body,
      });
    },
    async get(id, expected) {
      try {
        const f = await g.check(id);
        if (
          f.appProperties?.photo_id !== expected.photoId ||
          f.appProperties?.inspection_id !== expected.draftId ||
          f.mimeType !== expected.mime || Number(f.size) !== expected.bytes ||
          !["image/jpeg", "image/png"].includes(f.mimeType) ||
          !(Number(f.size) > 0 && Number(f.size) <= 2097152)
        ) throw new ProviderError("HASH_MISMATCH");
        const res = await g.request(
          "drive",
          "files/" + fileId(id) + "?alt=media",
        );
        const bytes = new Uint8Array(Number(f.size));
        const reader = res.body?.getReader();
        if (!reader) throw new ProviderError("TEMPORARY", true);
        let n = 0;
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (n + value.length > bytes.length) {
              throw new ProviderError("HASH_MISMATCH");
            }
            bytes.set(value, n);
            n += value.length;
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
        if (n !== bytes.length) throw new ProviderError("HASH_MISMATCH");
        return bytes;
      } catch (e) {
        if (e instanceof ProviderError && e.code === "MISSING") return null;
        throw e;
      }
    },
  };
}
function range(tab: Row["tab"], row: number) {
  return "'" + tab + "'!A" + row + ":" +
    String.fromCharCode(64 + columns[tab].length) + row;
}
export function sheetsAdapter(g: GoogleClient): Sheets {
  return {
    async read(book, rows) {
      await g.check(book, workbookMime);
      const info = await g.json(
        "sheets",
        fileId(book) +
          "?fields=sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))",
      );
      const tabs = [...new Set(rows.map((r) => r.tab))];
      const requests = [];
      for (const tab of tabs) {
        const grid = info.sheets.find((s: { properties: { title: string } }) =>
          s.properties.title === tab
        )?.properties;
        if (!grid || grid.gridProperties.columnCount < columns[tab].length) {
          throw new ProviderError("SETUP_REQUIRED");
        }
        const gap = Math.max(
          ...rows.filter((r) => r.tab === tab).map((r) => r.row),
        ) - grid.gridProperties.rowCount;
        if (gap > 5000) throw new ProviderError("GRID_LIMIT");
        if (gap > 0) {
          requests.push({
            appendDimension: {
              sheetId: grid.sheetId,
              dimension: "ROWS",
              length: Math.ceil(gap / 500) * 500,
            },
          });
        }
      }
      if (requests.length) {
        await g.json("sheets", book + ":batchUpdate", { requests });
      }
      const ranges = [
        ...tabs.map((t) => range(t, 1)),
        ...rows.map((r) => range(r.tab, r.row)),
      ];
      const result: Cell[][] = [];
      for (let start = 0; start < ranges.length; start += 40) {
        const params = new URLSearchParams({
          valueRenderOption: "UNFORMATTED_VALUE",
        });
        for (const r of ranges.slice(start, start + 40)) {
          params.append("ranges", r);
        }
        const batch = await g.json(
          "sheets",
          book + "/values:batchGet?" + params,
        );
        for (const item of batch.valueRanges) {
          result.push(item.values?.[0] ?? []);
        }
      }
      for (const tab of tabs) {
        if (JSON.stringify(result.shift()) !== JSON.stringify(columns[tab])) {
          throw new ProviderError("HEADER_DRIFT");
        }
      }
      return result;
    },
    async write(book, rows) {
      const data = rows.map((r) => ({
        range: range(r.tab, r.row),
        values: [r.values],
      }));
      const result = await g.json(
        "sheets",
        fileId(book) + "/values:batchUpdate",
        { valueInputOption: "RAW", data },
      );
      if (
        result.totalUpdatedRows !== rows.length ||
        result.responses?.length !== rows.length
      ) throw new ProviderError("INCOMPLETE_WRITE", true);
    },
  };
}
