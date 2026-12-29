import { type InspectionRoute, inspectionRoutes, save } from "./inspections.ts";
import { accounts, type AccountWrite, fleet, password } from "./contracts.ts";

export interface Config {
  url: string;
  anon: string;
  service: string;
  origins: string[];
}
export type Operation =
  | InspectionRoute
  | "admin-users"
  | "fleet-mutate"
  | "change-password";
type RequestFn = (url: string, init: RequestInit) => Promise<Response>;
type Json = Record<string, unknown>;
class Problem extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
function unauthorized() {
  return new Problem(401, "SESSION_EXPIRED", "Sign in again to continue.");
}
function invalid() {
  return new Problem(422, "INVALID_INPUT", "Check the fields and try again.");
}
function denied() {
  return new Problem(
    403,
    "FORBIDDEN",
    "Your account cannot perform this action.",
  );
}
function unavailable() {
  return new Problem(
    503,
    "UNAVAILABLE",
    "Service unavailable. Check the current record before retrying.",
  );
}
function recovery() {
  return new Problem(
    503,
    "ACCOUNT_RECOVERY",
    "Account change interrupted. Contact an administrator to check access and reset credentials.",
  );
}
function conflict() {
  return new Problem(
    409,
    "CONFLICT",
    "The record changed or already exists. Refresh and check before retrying.",
  );
}
const isUuid = (s: unknown): s is string =>
  typeof s === "string" &&
  /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(s);

async function readBody(request: Request, max: number) {
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim() !==
      "application/json" || !request.body
  ) throw invalid();

  if (Number(request.headers.get("content-length")) > max) throw invalid();
  const reader = request.body.getReader();
  const text = new TextDecoder();
  let size = 0, raw = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw invalid();
    }
    raw += text.decode(value, { stream: true });
  }
  try {
    return JSON.parse(raw + text.decode()) as unknown;
  } catch {
    throw invalid();
  }
}

function verifiedSession(jwt: string) {
  // Called only after GET /auth/v1/user has authenticated this exact bearer.
  try {
    const part = jwt.split(".")[1]!;
    const payload = JSON.parse(
      atob(part.replaceAll("-", "+").replaceAll("_", "/")),
    );
    if (!isUuid(payload.session_id)) throw unauthorized();
    return payload.session_id as string;
  } catch {
    throw unauthorized();
  }
}
function temporarySecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)) + "aA8!";
}

function transport(config: Config, send: RequestFn) {
  async function call(
    path: string,
    method: string,
    body?: Json,
    token?: string,
    admin = false,
  ): Promise<Json> {
    const key = admin ? config.service : config.anon;
    const response = await send(config.url + path, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        apikey: key,
        Authorization: "Bearer " + (token ?? key),
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json().catch(() => null);
    if (response.ok) return result ?? {};
    if (response.status === 429 || result?.code === "P0429") {
      throw new Problem(
        429,
        "RATE_LIMIT",
        "Too many requests. Wait a minute and try again.",
      );
    }
    if (result?.code === "P0408") {
      throw new Problem(
        409,
        "ALREADY_INSPECTED",
        "An inspection was already submitted for this vehicle today.",
      );
    }
    if (result?.code === "P0410") {
      throw new Problem(
        409,
        "EXPIRED_DRAFT",
        "The inspection date has passed. Start a new inspection for today.",
      );
    }
    if (result?.code === "P0423") {
      throw new Problem(
        422,
        "EVIDENCE_INCOMPLETE",
        "Complete required evidence before submitting.",
      );
    }
    if (
      result?.code === "40001" &&
      (path.endsWith("/save_draft") || path.endsWith("/finalize_inspection"))
    ) {
      throw new Problem(
        409,
        "DRAFT_CONFLICT",
        "This draft changed. Reload the saved draft to continue.",
      );
    }
    if (result?.code === "40001") throw conflict();
    if (response.status >= 500) throw unavailable();
    if (path === "/auth/v1/user" && method === "GET") throw unauthorized();
    if (path.includes("grant_type=password")) {
      throw new Problem(
        422,
        "CREDENTIAL_CHECK",
        "The current password could not be verified.",
      );
    }
    if (result?.code === "42501" || response.status === 403) throw denied();
    if (result?.code === "P0409") {
      throw new Problem(
        409,
        "ASSIGNMENTS_EXIST",
        "Close affected assignments first.",
      );
    }
    if (result?.code === "23P01") {
      throw new Problem(
        409,
        "OVERLAP",
        "This vehicle already has an assignment for those dates.",
      );
    }
    if (
      ["23505", "email_exists", "user_already_exists"].includes(
        result?.code,
      ) || response.status === 409
    ) throw conflict();
    if (response.status === 401) throw unauthorized();
    throw invalid();
  }
  return {
    rpc: (name: string, args: Json) =>
      call("/rest/v1/rpc/" + name, "POST", args, undefined, true),
    admin: (id: string, data: Json) =>
      call(
        "/auth/v1/admin/users" + (id ? "/" + id : ""),
        id ? "PUT" : "POST",
        data,
        undefined,
        true,
      ),
    user: (token: string) => call("/auth/v1/user", "GET", undefined, token),
    verify: (email: string, pass: string) =>
      call("/auth/v1/token?grant_type=password", "POST", {
        email,
        password: pass,
      }),
    change: (token: string, pass: string) =>
      call("/auth/v1/user", "PUT", { password: pass }, token),
    logout: (token: string) =>
      call("/auth/v1/logout?scope=local", "POST", undefined, token),
  };
}
type Transport = ReturnType<typeof transport>;
type Actor = { p_actor: string; p_session: string };

async function remediate(
  api: Transport,
  actor: Actor,
  target: string,
  reason: string,
) {
  await api.rpc("account_remediation", {
    p_actor: actor.p_actor,
    p_target: target,
    p_reason: reason,
  })
    .catch(() => console.error("ACCOUNT_REMEDIATION_AUDIT_UNAVAILABLE"));
}
async function changePassword(
  api: Transport,
  actor: Actor,
  email: unknown,
  input: unknown,
) {
  const parsed = password.safeParse(input);
  if (!parsed.success || typeof email !== "string") throw invalid();
  const current = await api.verify(email, parsed.data.temporaryPassword);
  const token = current.access_token;
  if (typeof token !== "string") throw unauthorized();
  try {
    if ((current.user as Json | undefined)?.id !== actor.p_actor) {
      throw denied();
    }
    const { version } = await api.rpc("password_begin", actor);
    try {
      await api.change(token, parsed.data.newPassword);
      return await api.rpc("password_finish", {
        ...actor,
        p_target: actor.p_actor,
        p_version: version,
      });
    } catch {
      await remediate(api, actor, actor.p_actor, "change-password");
      throw recovery();
    }
  } finally {
    await api.logout(token).catch(() => {});
  }
}
async function account(api: Transport, actor: Actor, body: AccountWrite) {
  if (body.action === "create") {
    const { email, ...details } = body;
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(email),
    );
    const profile = {
      ...details,
      emailDigest: btoa(String.fromCharCode(...new Uint8Array(digest))),
    };
    const reservation = await api.rpc("begin_provision", {
      ...actor,
      p_body: profile,
    });
    if (reservation.reserved !== true) throw conflict();
    const secret = temporarySecret();
    const auth = await api.admin("", {
      email,
      password: secret,
      email_confirm: true,
    });
    if (!isUuid(auth.id)) throw unavailable();
    try {
      const result = await api.rpc("admin_change_scope", {
        ...actor,
        p_body: { ...profile, userId: auth.id },
      });
      return { ...result, temporaryPassword: secret };
    } catch {
      // A lost database response can conceal a committed profile. Ban rather than delete.
      await api.admin(auth.id, { ban_duration: "876000h" }).catch(() =>
        console.error("PROVISION_BAN_FAILED")
      );
      await remediate(api, actor, auth.id, "provision");
      throw recovery();
    }
  }
  const result = await api.rpc("admin_change_scope", {
    ...actor,
    p_body: body,
  });
  if (body.action === "change-role") return result;
  if (body.action === "reset" && result.replayed) throw conflict();
  try {
    if (body.action === "disable") {
      await api.admin(body.userId, { ban_duration: "876000h" });
      return result;
    }
    const secret = temporarySecret();
    await api.admin(body.userId, { password: secret });
    await api.rpc("password_finish", {
      ...actor,
      p_target: body.userId,
      p_version: result.version,
    });
    return { id: body.userId, temporaryPassword: secret };
  } catch {
    await remediate(api, actor, body.userId, body.action);
    throw recovery();
  }
}
export function handler(
  operation: Operation,
  config: Config,
  send: RequestFn = fetch,
) {
  return async (request: Request) => {
    const id = crypto.randomUUID();
    const origin = request.headers.get("Origin");
    const headers = new Headers({
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      "Vary": "Origin",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Methods": operation === "inspection-draft"
        ? "POST, PATCH, OPTIONS"
        : "POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "authorization, apikey, content-type, x-client-info",
    });
    const reply = (status: number, data: Json) =>
      new Response(JSON.stringify(data), { status, headers });
    try {
      if (origin !== null) {
        if (!config.origins.includes(origin)) throw denied();
        headers.set("Access-Control-Allow-Origin", origin);
      }
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers });
      }
      const patch = operation === "inspection-draft" &&
        request.method === "PATCH";
      if (request.method !== "POST" && !patch) {
        throw new Problem(405, "METHOD", "Use POST.");
      }
      if (!config.anon || !config.service || !config.url) throw unavailable();
      const token = /^Bearer ([^\s]+)$/i.exec(
        request.headers.get("Authorization") ?? "",
      )?.[1];
      if (!token) throw unauthorized();
      const api = transport(config, send);
      const user = await api.user(token);
      if (!isUuid(user.id)) throw unauthorized();
      const actor = { p_actor: user.id, p_session: verifiedSession(token) };
      const input = await readBody(
        request,
        patch
          ? 900000
          : operation === "template-publish"
          ? 256000
          : operation === "correction"
          ? 32000
          : 16384,
      );
      if (operation in inspectionRoutes) {
        const route = patch
          ? { schema: save, rpc: "save_draft" }
          : inspectionRoutes[operation as InspectionRoute];
        const parsed = route.schema.safeParse(input);
        if (!parsed.success) throw invalid();
        // These RPCs lock and authorize the verified session before writing.
        return reply(
          200,
          await api.rpc(route.rpc, { ...actor, p_body: parsed.data }),
        );
      }
      const ctx = await api.rpc("staff_context", {
        ...actor,
        p_operation: operation,
      });
      if (operation === "change-password") {
        return reply(200, await changePassword(api, actor, user.email, input));
      }
      if (operation === "admin-users") {
        if (ctx.role !== "admin") throw denied();
        const validated = accounts.safeParse(input);
        if (!validated.success) throw invalid();
        return reply(200, await account(api, actor, validated.data));
      }
      if (ctx.role !== "senior" && ctx.role !== "admin") throw denied();
      const validated = fleet.safeParse(input);
      if (!validated.success) throw invalid();
      return reply(
        200,
        await api.rpc("fleet_mutate", { ...actor, p_body: validated.data }),
      );
    } catch (error) {
      const e = error instanceof Problem ? error : unavailable();
      return reply(e.status, {
        error: { code: e.code, message: e.message, requestId: id },
      });
    }
  };
}
