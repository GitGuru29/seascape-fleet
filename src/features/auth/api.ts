import { remoteInspections } from "../inspections/remote";
import { remoteReporting } from "../reporting/api";
import { InspectionError } from "../inspections/model";
import { liveTemplate, liveTemplateItem, type TemplatesReader } from "../templates/LiveTemplates";
import { z } from "zod";
import type { Provider } from "./provider";
import {
  empty,
  profile,
  schemas,
  pageSize,
  type Entity,
  type Directory,
  type Row,
  type Profile,
  type Write,
} from "../administration/records";
const fields = {
  profiles:
    "id,version,display_name,employee_code,role,active,must_change_password,site_memberships(site_id)",
  sites: "id,version,name,active,active_from,active_until",
  vehicles:
    "id,version,site_id,registration,fleet_code,serial_no,year_of_manufacture,asset_type,identifier_status,category,active,active_from,active_until",
  drivers: "id,version,site_id,display_name,employee_code,active,active_from,active_until",
  assignments: "id,version,supervisor_id,vehicle_id,valid_from,valid_until,cancelled_at",
};
const receipt = z.object({ temporaryPassword: z.string().optional(), id: z.uuid() });
export function apiFor(
  config: { url: string; key: string },
  auth: Provider,
  userId: string,
  expire: () => void,
) {
  async function request(path: string, body?: unknown, method = "POST") {
    const session = await auth.session();
    if (!session || session.userId !== userId) {
      expire();
      throw new Error("Session expired.");
    }
    const res = await fetch(config.url + path, {
      headers: {
        apikey: config.key,
        Authorization: "Bearer " + session.token,
        ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(25000),
      ...(body ? { method, body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
    }).catch(() => {
      throw new InspectionError(
        "INTERRUPTED",
        "Connection interrupted. Check whether your changes were saved before retrying.",
      );
    });
    if (res.status === 401) {
      expire();
      throw new Error("Session expired.");
    }
    if (res.ok && res.headers.get("Content-Type")?.startsWith("image/")) return await res.blob();
    if (res.ok && res.headers.get("Content-Type")?.startsWith("text/csv")) {
      return {
        csv: await res.text(),
        rowCount: Number(res.headers.get("X-Report-Row-Count") ?? "0"),
        truncated: res.headers.get("X-Report-Truncated") === "true",
        scheduleConfigured: res.headers.get("X-Report-Schedule-Configured") === "true",
        expected: Number(res.headers.get("X-Report-Expected") ?? "0"),
        completed: Number(res.headers.get("X-Report-Completed") ?? "0"),
        missing: Number(res.headers.get("X-Report-Missing") ?? "0"),
      };
    }
    const result = await res.json().catch(() => null);
    if (!res.ok)
      throw new InspectionError(
        typeof result?.error?.code === "string" ? result.error.code : "UNAVAILABLE",
        body && typeof result?.error?.message === "string"
          ? result.error.message
          : "Access unavailable. Refresh or sign in again.",
      );
    return result as unknown;
  }
  async function getProfile() {
    const rows = profile
      .array()
      .parse(
        await request(
          "/rest/v1/profiles?select=id,display_name,employee_code,role,active,must_change_password,version&id=eq." +
            userId +
            "&limit=1",
        ),
      );
    if (!rows[0]?.active) {
      expire();
      throw new Error("This account is not active.");
    }
    return rows[0];
  }
  async function list(table: Entity, offset: number, limit: number, filter = "") {
    const rows = await request(
      "/rest/v1/" +
        table +
        "?select=" +
        fields[table] +
        "&order=id.asc&limit=" +
        limit +
        "&offset=" +
        offset +
        filter,
    );
    return schemas[table].array().parse(rows);
  }
  async function read(actor: Profile, table: Entity, page: number, optionPages: number) {
    const rows = await list(table, page * pageSize, pageSize + 1);
    const data: Directory = { ...empty, [table]: rows.slice(0, pageSize) };
    // References are fetched only where needed and in explicit, bounded pages.
    const refs: Entity[] = [];
    if (table !== "sites") refs.push("sites");
    if (table === "assignments") {
      refs.push("vehicles");
      if (actor.role === "admin" || actor.role === "senior") refs.push("profiles");
      else if (actor.role === "supervisor") data.profiles = [{ ...actor, site_memberships: [] }];
    }
    let moreOptions = false;
    for (const ref of refs) {
      const options: Row[] = [];
      for (let index = 0; index < optionPages; index++) {
        const values = await list(
          ref,
          index * 99,
          100,
          ref === "profiles" ? "&role=eq.supervisor" : "",
        );
        options.push(...values.slice(0, 99));
        if (values.length < 100) break;
        if (index === optionPages - 1) moreOptions = true;
      }
      Object.assign(data, { [ref]: options });
    }
    return { data, hasNext: rows.length > pageSize, moreOptions };
  }
  const write: Write = async (change) => {
    const result = receipt.parse(
      await request(
        "/functions/v1/" + ("entity" in change ? "fleet-mutate" : "admin-users"),
        change,
      ),
    );
    return result.temporaryPassword ? { temporaryPassword: result.temporaryPassword } : {};
  };
  return {
    inspections: (role: Profile["role"]) => remoteInspections(request, role),
    reporting: (role: Profile["role"]) => remoteReporting(request, role),
    templates: (): TemplatesReader => ({
      async list() {
        return liveTemplate
          .array()
          .parse(
            await request(
              "/rest/v1/checklist_templates?select=id,code,version,category,title,answer_style,meter_type,published_at,demo_only&order=category.asc,version.desc&limit=25",
            ),
          );
      },
      async items(templateId: string) {
        return liveTemplateItem
          .array()
          .parse(
            await request(
              "/rest/v1/checklist_items?select=id,item_code,section,label_en,label_si,invert_polarity,review_note,sort_order&template_id=eq." +
                z.uuid().parse(templateId) +
                "&order=sort_order.asc&limit=100",
            ),
          );
      },
    }),
    getProfile,
    read,
    write,
    changePassword: (temporaryPassword: string, newPassword: string) =>
      request("/functions/v1/change-password", { temporaryPassword, newPassword }),
  };
}
export type Api = ReturnType<typeof apiFor>;
