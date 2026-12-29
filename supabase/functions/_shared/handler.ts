import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  BadPhoto,
  mockDrive,
  multipart,
  recoverEvidence,
  type Reservation,
  uploadEvidence,
  verified,
} from "./photos.ts";
import { mockSheets, runWorker } from "./mirror.ts";
import { driveAdapter, type GoogleClient, sheetsAdapter } from "./google.ts";
import { type InspectionRoute, inspectionRoutes, save } from "./inspections.ts";
import {
  accounts,
  type AccountWrite,
  employeeSignIn,
  fleet,
  password,
} from "./contracts.ts";
import { sanitizeMetadata } from "./audit.ts";
import {
  auditQuery,
  buildReportCsv,
  overviewQuery,
  reportRequest,
  reportRow,
  requeueRequest,
  scheduleCapture,
  storageAlertLevel,
} from "./reporting.ts";

export interface Config {
  url: string;
  anon: string;
  service: string;
  origins: string[];
  mode?: string;
  google?: GoogleClient;
  workerSecret?: string;
}
export type Operation =
  | "sign-in"
  | "upload-evidence"
  | "evidence-content"
  | "sync-worker"
  | "executive-overview"
  | "schedule-snapshot"
  | "report-export"
  | "audit-log"
  | "integration-health"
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
function invalidCredentials() {
  return new Problem(
    401,
    "INVALID_CREDENTIALS",
    "Unable to sign in. Check your credentials and connection.",
  );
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
      (result?.code === "PT409" || result?.code === "40001") &&
      (path.endsWith("/save_draft") || path.endsWith("/finalize_inspection"))
    ) {
      throw new Problem(
        409,
        "DRAFT_CONFLICT",
        "This draft changed. Reload the saved draft to continue.",
      );
    }
    if (result?.code === "P0409") {
      throw new Problem(
        409,
        "ASSIGNMENTS_EXIST",
        "Close affected assignments first.",
      );
    }
    if (result?.code === "P0422") throw invalid();
    if (result?.code === "PT409" || result?.code === "40001") throw conflict();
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
    const cleanEmail = body.email ?? null;
    const cleanCode = body.employeeCode ?? null;
    const digestSource = cleanEmail ?? ("employee:" + cleanCode);
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(digestSource),
    );
    const profile = {
      idempotencyKey: body.idempotencyKey,
      action: body.action,
      role: body.role,
      scope: body.scope,
      displayName: body.displayName,
      ...(cleanCode ? { employeeCode: cleanCode } : {}),
      emailDigest: btoa(String.fromCharCode(...new Uint8Array(digest))),
    };
    const reservation = await api.rpc("begin_provision", {
      ...actor,
      p_body: profile,
    });
    if (reservation.reserved !== true) throw conflict();
    const secret = temporarySecret();
    const authEmail = cleanEmail ??
      ("emp." + crypto.randomUUID() + "@auth.seascape.invalid");
    const auth = await api.admin("", {
      email: authEmail,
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
function enforceWorker(request: Request, secret: string | undefined) {
  const actual = request.headers.get("x-worker-secret") ?? "";
  const enc = new TextEncoder();
  const expected = enc.encode(secret), supplied = enc.encode(actual);
  if (
    !secret || expected.length < 32 || expected.length !== supplied.length ||
    !timingSafeEqual(expected, supplied)
  ) throw unauthorized();
}
function integration(config: Config) {
  if (config.mode === "mock") return "mock";
  if (config.mode === "google" && config.google) return "google";
  throw unavailable();
}
function query(request: Request) {
  const params = new URL(request.url).searchParams;
  const fields = Object.fromEntries(params);
  if (Object.keys(fields).length !== Array.from(params.keys()).length) {
    throw invalid();
  }
  return fields;
}
export function handler(
  operation: Operation,
  config: Config,
  send: RequestFn = fetch,
) {
  return async (request: Request) => {
    const id = crypto.randomUUID();
    const origin = request.headers.get("Origin");
    const methods =
      operation === "evidence-content" || operation === "audit-log" ||
        operation === "executive-overview"
        ? ["GET"]
        : operation === "integration-health"
        ? ["GET", "POST"]
        : operation === "upload-evidence"
        ? ["POST", "DELETE"]
        : operation === "inspection-draft"
        ? ["POST", "PATCH"]
        : ["POST"];
    const headers = new Headers({
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      "Vary": "Origin",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Methods": [...methods, "OPTIONS"].join(", "),
      "Access-Control-Allow-Headers":
        "authorization, apikey, content-type, x-client-info",
      ...(operation === "report-export"
        ? {
          "Access-Control-Expose-Headers":
            "Content-Disposition, X-Report-Row-Count, X-Report-Truncated, X-Report-Schedule-Configured, X-Report-Expected, X-Report-Completed, X-Report-Missing",
        }
        : {}),
    });
    const reply = (status: number, data: Json) =>
      new Response(JSON.stringify(data), { status, headers });
    try {
      if (operation === "sync-worker") {
        if (origin !== null || request.method !== "POST") throw denied();
        enforceWorker(request, config.workerSecret);
        const args = z.strictObject({ mode: z.literal("reconcile").optional() })
          .safeParse(query(request));
        if (
          !args.success ||
          (request.body &&
            !z.strictObject({}).safeParse(await readBody(request, 64)).success)
        ) throw invalid();
        const mode = integration(config);
        if (!config.service || !config.url) throw unavailable();
        const rpc = transport(config, send).rpc;
        return reply(
          200,
          await runWorker(
            rpc,
            mode === "mock" ? mockSheets(rpc) : sheetsAdapter(config.google!),
            mode,
            !!args.data.mode,
          ),
        );
      }
      if (origin !== null) {
        if (!config.origins.includes(origin)) throw denied();
        headers.set("Access-Control-Allow-Origin", origin);
      }
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers });
      }
      const patch = operation === "inspection-draft" &&
        request.method === "PATCH";
      if (!methods.includes(request.method)) {
        throw new Problem(405, "METHOD", "Unsupported method.");
      }
      if (!config.anon || !config.service || !config.url) throw unavailable();
      if (operation === "sign-in") {
        const rawBody = await readBody(request, 2048);
        const clientIp = request.headers.get("cf-connecting-ip") ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "local";
        const hashBytes = new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(
              clientIp + ":" + config.service.slice(0, 16),
            ),
          ),
        );
        const clientHash = Array.from(hashBytes)
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        const parsed = employeeSignIn.safeParse(rawBody);
        if (!parsed.success) throw invalidCredentials();
        const api = transport(config, send);
        const lookup = await api.rpc("resolve_employee_login", {
          p_employee_code: parsed.data.employeeCode,
          p_client_hash: clientHash,
        });
        const resolvedEmail = typeof lookup.email === "string" &&
            lookup.email.length > 0
          ? lookup.email
          : null;
        let verifiedAuth: Json;
        try {
          verifiedAuth = await api.verify(
            resolvedEmail ??
              ("unmatched." + crypto.randomUUID() + "@auth.seascape.invalid"),
            parsed.data.password,
          );
        } catch (error) {
          if (error instanceof Problem && error.code === "CREDENTIAL_CHECK") {
            throw invalidCredentials();
          }
          throw error;
        }
        const userId = (verifiedAuth.user as Json | undefined)?.id;
        if (
          !resolvedEmail ||
          typeof verifiedAuth.access_token !== "string" ||
          typeof verifiedAuth.refresh_token !== "string" ||
          !isUuid(userId)
        ) throw invalidCredentials();
        return reply(200, {
          accessToken: verifiedAuth.access_token,
          refreshToken: verifiedAuth.refresh_token,
          userId,
        });
      }
      const token = /^Bearer ([^\s]+)$/i.exec(
        request.headers.get("Authorization") ?? "",
      )?.[1];
      if (!token) throw unauthorized();
      const api = transport(config, send);
      const user = await api.user(token);
      if (!isUuid(user.id)) throw unauthorized();
      const actor = { p_actor: user.id, p_session: verifiedSession(token) };
      if (operation === "executive-overview") {
        const parsed = overviewQuery.safeParse(query(request));
        if (!parsed.success) throw invalid();
        return reply(
          200,
          await api.rpc("executive_overview", {
            ...actor,
            p_body: parsed.data,
          }),
        );
      }
      if (operation === "audit-log") {
        const parsed = auditQuery.safeParse(query(request));
        if (!parsed.success) throw invalid();
        const { page, ...rest } = parsed.data;
        const data = await api.rpc("audit_feed", {
          ...actor,
          p_body: { ...rest, page: page ? Number(page) : 0 },
        });
        const entries = Array.isArray(data.entries)
          ? data.entries.map((entry) =>
            entry && typeof entry === "object"
              ? {
                ...(entry as Json),
                metadata: sanitizeMetadata((entry as Json).metadata),
              }
              : entry
          )
          : [];
        return reply(200, { ...data, entries });
      }
      if (operation === "integration-health" && request.method === "GET") {
        const data = await api.rpc("integration_health_read", actor);
        const storage = (data.storage ?? {}) as Record<string, number>;
        return reply(200, {
          ...data,
          storage: {
            ...storage,
            dbAlert: storageAlertLevel(
              Number(storage.dbBytes ?? 0),
              Number(storage.dbQuotaBytes ?? 500_000_000),
            ),
            driveAlert: storageAlertLevel(
              Number(storage.photoBytes ?? 0),
              Number(storage.driveQuotaBytes ?? 15_000_000_000),
            ),
          },
        });
      }
      if (operation === "evidence-content" || operation === "upload-evidence") {
        const mode = integration(config);
        const drive = mode === "mock"
          ? mockDrive(api.rpc)
          : driveAdapter(config.google!, api.rpc);
        if (operation === "evidence-content") {
          const parsed = z.union([
            z.strictObject({ inspectionId: z.uuid(), list: z.literal("true") }),
            z.strictObject({ inspectionId: z.uuid(), photoId: z.uuid() }),
          ]).safeParse(query(request));
          if (!parsed.success) throw invalid();
          const photoId = "photoId" in parsed.data ? parsed.data.photoId : null;
          const args = {
            ...actor,
            p_inspection: parsed.data.inspectionId,
            p_photo: photoId,
          };
          const data = await api.rpc("evidence_read", args);
          if (!photoId) {
            return reply(200, {
              photos: data.photos,
              syncStatus: data.syncStatus,
              mode,
            });
          }
          const photo = data as unknown as Reservation;
          if (
            !["image/jpeg", "image/png"].includes(photo.mime) ||
            photo.fileId.startsWith("mock-") !== (mode === "mock")
          ) throw denied();
          const bytes = await verified(drive, {
            ...photo,
            photoId,
            draftId: parsed.data.inspectionId,
          });
          await api.rpc("evidence_read", args);
          headers.set("Content-Type", photo.mime);
          return new Response(new Uint8Array(bytes), { headers });
        }
        if (request.method === "DELETE") {
          const body = z.strictObject({ draftId: z.uuid(), photoId: z.uuid() })
            .safeParse(await readBody(request, 1024));
          if (!body.success) throw invalid();
          return reply(
            200,
            await api.rpc("photo_mutate", {
              ...actor,
              p_action: "remove",
              p_body: { ...body.data, mode },
            }),
          );
        }
        if (
          request.headers.get("Content-Type")?.split(";")[0] ===
            "application/json"
        ) {
          const recovery = z.strictObject({
            action: z.literal("verify"),
            draftId: z.uuid(),
            photoId: z.uuid(),
          }).safeParse(await readBody(request, 1024));
          if (!recovery.success) throw invalid();
          const { draftId, photoId } = recovery.data;
          return reply(
            200,
            await recoverEvidence(
              api.rpc,
              drive,
              actor,
              { draftId, photoId },
              mode,
            ),
          );
        }
        const upload = await multipart(request);
        const { draftId, photoId, itemId } = upload;
        await api.rpc("photo_mutate", {
          ...actor,
          p_action: "preflight",
          p_body: { draftId, photoId, itemId, mode },
        });
        return reply(
          200,
          await uploadEvidence(api.rpc, drive, actor, upload, mode),
        );
      }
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
      if (operation === "schedule-snapshot") {
        const parsed = scheduleCapture.safeParse(input);
        if (!parsed.success) throw invalid();
        return reply(
          200,
          await api.rpc("capture_schedule_day", {
            ...actor,
            p_body: parsed.data,
          }),
        );
      }
      if (operation === "integration-health") {
        const parsed = requeueRequest.safeParse(input);
        if (!parsed.success) throw invalid();
        return reply(
          200,
          await api.rpc("requeue_sync_job", { ...actor, p_body: parsed.data }),
        );
      }
      if (operation === "report-export") {
        const parsed = reportRequest.safeParse(input);
        if (!parsed.success) throw invalid();
        const result = await api.rpc("report_export", {
          ...actor,
          p_body: parsed.data,
        });
        const rows = reportRow.array().safeParse(result.rows);
        if (!rows.success) throw unavailable();
        const summary = (result.summary ?? {}) as Record<string, unknown>;
        const csv = buildReportCsv(rows.data);
        const filename =
          `seascape-inspections-${parsed.data.dateFrom}-to-${parsed.data.dateTo}.csv`;
        headers.set("Content-Type", "text/csv; charset=utf-8");
        headers.set(
          "Content-Disposition",
          `attachment; filename="${filename}"`,
        );
        headers.set(
          "X-Report-Row-Count",
          String(result.rowCount ?? rows.data.length),
        );
        headers.set("X-Report-Truncated", result.truncated ? "true" : "false");
        headers.set(
          "X-Report-Schedule-Configured",
          summary.scheduleConfigured ? "true" : "false",
        );
        headers.set("X-Report-Expected", String(summary.expected ?? 0));
        headers.set("X-Report-Completed", String(summary.completed ?? 0));
        headers.set("X-Report-Missing", String(summary.missing ?? 0));
        return new Response(csv, { status: 200, headers });
      }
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
      // Fleet mutations are restricted strictly to Administrator (owner policy 2026-12-29).
      if (ctx.role !== "admin") throw denied();
      const validated = fleet.safeParse(input);
      if (!validated.success) throw invalid();
      return reply(
        200,
        await api.rpc("fleet_mutate", { ...actor, p_body: validated.data }),
      );
    } catch (error) {
      const e = error instanceof Problem
        ? error
        : error instanceof BadPhoto
        ? invalid()
        : unavailable();
      return reply(e.status, {
        error: { code: e.code, message: e.message, requestId: id },
      });
    }
  };
}
