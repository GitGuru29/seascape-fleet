// Owner-operated desktop OAuth only. No automatic consent or background login.
import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { resolve, join, isAbsolute } from "node:path";
import { realpathSync, statSync, existsSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { columns } from "../../supabase/functions/_shared/mirror.ts";
import {
  googleClient,
  tokenUrl,
  scope,
  folderMime,
  workbookMime,
} from "../../supabase/functions/_shared/google.ts";

export function authorization(clientId, redirect) {
  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(32).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope,
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  return {
    url,
    verifier,
    code: (callback) => {
      const u = new URL(callback, redirect);
      if (
        u.origin !== new URL(redirect).origin ||
        u.pathname !== "/" ||
        u.searchParams.getAll("state").length !== 1 ||
        u.searchParams.get("state") !== state ||
        u.searchParams.has("error") ||
        u.searchParams.getAll("code").length !== 1
      )
        throw new Error("Consent was not verified");
      return u.searchParams.get("code");
    },
  };
}
async function consent(clientId, clientSecret) {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const redirect = "http://127.0.0.1:" + server.address().port + "/";
  const flow = authorization(clientId, redirect);
  try {
    const code = await new Promise((accept, reject) => {
      const timeout = setTimeout(() => reject(new Error("Consent timed out")), 180000);
      server.on("request", (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Referrer-Policy", "no-referrer");
        try {
          if (req.method !== "GET" || req.headers.host !== new URL(redirect).host)
            throw new Error();
          const value = flow.code(req.url);
          if (!value) throw new Error();
          clearTimeout(timeout);
          res.end("Consent received. Return to the local setup tool.");
          accept(value);
        } catch {
          res.writeHead(400);
          res.end("Invalid callback.");
        }
      });
      console.log(
        "Open the following consent link in the owner's local browser. Do not share the link.",
      );
      console.log(flow.url.href);
    });
    const r = await fetch(tokenUrl, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        code_verifier: flow.verifier,
        redirect_uri: redirect,
        grant_type: "authorization_code",
      }),
    });
    const result = await r.json();
    if (!r.ok || result.scope !== scope || !result.refresh_token)
      throw new Error("Consent incomplete");
    return result.refresh_token;
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
export async function provision(g, year) {
  if (!/^20\d\d$/.test(year)) throw new Error("Expected a four digit year");
  await g.owner();
  async function obtain(marker, name, mimeType, parent) {
    const q =
      "trashed=false and appProperties has { key='fleet_resource' and value='" + marker + "' }";
    const list = await g.json(
      "drive",
      "files?" + new URLSearchParams({ q, pageSize: "2", fields: "nextPageToken,files(id)" }),
    );
    if (list.nextPageToken || list.files.length > 1) throw new Error("Multiple matching files");
    const found = list.files[0]?.id;
    const result =
      found ??
      (
        await g.json("drive", "files?fields=id", {
          name,
          mimeType,
          appProperties: { fleet_resource: marker },
          ...(parent ? { parents: [parent] } : {}),
        })
      ).id;
    await g.check(result, mimeType, parent);
    return { id: result, fresh: !found };
  }
  const root = (await obtain("root", "Seascape Fleet Management", folderMime)).id;
  const registers = (await obtain("registers", "Registers", folderMime, root)).id;
  const evidence = (await obtain("evidence", "Evidence", folderMime, root)).id;
  for (const name of ["Backups", "Documentation"])
    await obtain(name.toLowerCase(), name, folderMime, root);
  const book = await obtain(
    "register-" + year,
    "Seascape Inspection Register " + year,
    workbookMime,
    registers,
  );
  const tabs = Object.keys(columns);
  if (book.fresh) {
    const meta = await g.json("sheets", book.id + "?fields=sheets(properties(sheetId))");
    const requests = tabs.map((title, n) =>
      n === 0
        ? {
            updateSheetProperties: {
              properties: { sheetId: meta.sheets[0].properties.sheetId, title },
              fields: "title",
            },
          }
        : { addSheet: { properties: { title } } },
    );
    await g.json("sheets", book.id + ":batchUpdate", { requests });
    await g.json("sheets", book.id + "/values:batchUpdate", {
      valueInputOption: "RAW",
      data: tabs.map((tab) => ({ range: "'" + tab + "'!A1", values: [columns[tab]] })),
    });
  }
  // Never overwrite a partially configured register on reconnect.
  const params = new URLSearchParams();
  for (const tab of tabs) params.append("ranges", "'" + tab + "'!1:1");
  const values = await g.json("sheets", book.id + "/values:batchGet?" + params);
  if (
    tabs.some(
      (tab, n) =>
        JSON.stringify(values.valueRanges[n]?.values?.[0]) !== JSON.stringify(columns[tab]),
    )
  )
    throw new Error("Header mismatch");
  return { root, book: book.id, evidence };
}
async function main() {
  const {
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
    GOOGLE_OWNER_EMAIL: owner,
    GOOGLE_SECRET_DIR: folder,
  } = process.env;
  const [flag, year] = process.argv.slice(2);
  if (
    flag !== "--owner-consent" ||
    !/^20\d\d$/.test(year) ||
    !clientId ||
    !clientSecret ||
    !owner ||
    !folder ||
    !isAbsolute(folder)
  ) {
    console.error(
      "Owner setup requires --owner-consent YYYY and the four protected environment variables in docs/INTEGRATIONS.md.",
    );
    process.exitCode = 1;
    return;
  }
  const directory = realpathSync(folder);
  const stat = statSync(directory);
  if (
    !stat.isDirectory() ||
    stat.mode & 0o077 ||
    stat.uid !== process.getuid() ||
    directory === resolve(".") ||
    directory.startsWith(resolve(".") + "/") ||
    directory.startsWith(resolve(import.meta.dirname, "../..") + "/") ||
    directory === resolve(import.meta.dirname, "../..")
  )
    throw new Error();
  const target = join(directory, "fleet-" + year + ".env");
  const mapping = join(directory, "register-" + year + ".sql");
  if (existsSync(target) || existsSync(mapping)) throw new Error();
  const refresh = await consent(clientId, clientSecret);
  const g = googleClient({ owner, clientId, clientSecret, refresh, root: "" });
  const { root, book, evidence } = await provision(g, year);
  if (![root, book, evidence].every((v) => /^[\w-]{5,200}$/.test(v))) throw new Error();
  const env = {
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
    GOOGLE_OWNER_EMAIL: owner,
    GOOGLE_REFRESH_TOKEN: refresh,
    GOOGLE_DRIVE_ROOT_FOLDER_ID: root,
    INTEGRATION_MODE: "google",
  };
  writeFileSync(
    target,
    Object.entries(env)
      .map(([k, v]) => k + "=" + JSON.stringify(v))
      .join("\n") + "\n",
    { flag: "wx", mode: 0o600 },
  );
  writeFileSync(
    mapping,
    [
      "begin;",
      "insert into private.integration_mode values ('google') on conflict(mode) do nothing;",
      "insert into private.drive_folders values ('" +
        root +
        "','Evidence','" +
        evidence +
        "') on conflict do nothing;",
      "insert into private.workbooks(workbook_period,spreadsheet_id) values ('" +
        year +
        "','" +
        book +
        "') on conflict do nothing;",
      "do $$ begin if not exists(select from private.workbooks where workbook_period='" +
        year +
        "' and spreadsheet_id='" +
        book +
        "') or not exists(select from private.drive_folders where parent_id='" +
        root +
        "' and folder_name='Evidence' and file_id='" +
        evidence +
        "') then raise exception 'mapping mismatch'; end if; end $$;",
      "commit;",
    ].join("\n") + "\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    "Owner and register checked. Import the protected output through the approved secret manager and review the mapping separately.",
  );
}
if (import.meta.main)
  main().catch(() => {
    console.error(
      "Setup stopped. Verify the protected directory, consent, owner, private sharing and register headers. Check for existing files before retrying.",
    );
    process.exitCode = 1;
  });
