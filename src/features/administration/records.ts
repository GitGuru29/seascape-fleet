import { z } from "zod";
import {
  assetType,
  identifierStatus,
  role,
  type AssetType,
  type IdentifierStatus,
  type Role,
  type Change,
} from "../../../supabase/functions/_shared/contracts.ts";

const common = { id: z.uuid(), version: z.int().positive() };
const active = {
  active: z.boolean(),
  active_from: z.iso.date(),
  active_until: z.iso.date().nullable(),
};
export const profile = z.object({
  ...common,
  role,
  display_name: z.string(),
  employee_code: z.string().nullable().optional(),
  active: z.boolean(),
  must_change_password: z.boolean(),
});
export type Profile = z.infer<typeof profile>;
export const schemas = {
  sites: z.object({ ...common, ...active, name: z.string() }),
  drivers: z.object({
    ...common,
    ...active,
    site_id: z.uuid(),
    display_name: z.string(),
    employee_code: z.string(),
  }),
  vehicles: z.object({
    ...common,
    ...active,
    site_id: z.uuid(),
    registration: z.string().nullable(),
    fleet_code: z.string().nullable().optional(),
    serial_no: z.string().nullable().optional(),
    year_of_manufacture: z.int().nullable().optional(),
    asset_type: assetType.optional(),
    identifier_status: identifierStatus.optional(),
    category: z.string(),
  }),
  assignments: z.object({
    ...common,
    vehicle_id: z.uuid(),
    supervisor_id: z.uuid(),
    valid_from: z.iso.date(),
    valid_until: z.iso.date().nullable(),
    cancelled_at: z.string().nullable(),
  }),
  profiles: profile.extend({ site_memberships: z.array(z.object({ site_id: z.uuid() })) }),
};
export type Entity = keyof typeof schemas;
export type Directory = { [K in Entity]: z.infer<(typeof schemas)[K]>[] };
export type Row = Directory[Entity][number];
export type AdminAction = "create" | "update" | "reset" | "disable" | "cancel";
export type Result = { temporaryPassword?: string };
export const roleNames: Record<Role, string> = {
  admin: "Administrator",
  junior: "Junior executive",
  senior: "Senior executive",
  supervisor: "Supervisor",
};
export const singular = {
  sites: "site",
  vehicles: "vehicle",
  drivers: "driver",
  assignments: "assignment",
  profiles: "account",
};
export const labels = {
  sites: "Sites",
  vehicles: "Vehicles",
  drivers: "Drivers",
  assignments: "Assignments",
  profiles: "Users",
};
export const fleetTabs = ["vehicles", "drivers", "sites", "assignments"] as const;
export const pageSize = 25;
export const empty: Directory = {
  sites: [],
  drivers: [],
  vehicles: [],
  profiles: [],
  assignments: [],
};
export const assetTypeNames: Record<AssetType, string> = {
  tipper: "Tipper",
  prime_mover: "Prime mover",
  trailer: "Trailer",
  truck: "Truck",
  forklift: "Forklift",
  loader: "Loader",
  other: "Other equipment",
};
export const identifierStatusNames: Record<IdentifierStatus, string> = {
  verified: "Verified plate",
  serial_only: "Serial number only",
  pending_plate: "Pending plate",
};
export function vehicleLabel(v: {
  registration: string | null;
  fleet_code?: string | null | undefined;
  serial_no?: string | null | undefined;
}) {
  const idText = v.registration ?? v.serial_no ?? null;
  if (v.fleet_code && idText) return v.fleet_code + " · " + idText;
  if (v.fleet_code) return v.fleet_code + " (plate pending)";
  return idText ?? "Unidentified vehicle";
}
// Fleet registration and mutations are restricted strictly to Administrator (owner policy 2026-12-29).
export function canManage(r: Role, _table: Entity) {
  return r === "admin";
}
export function effective(row: Row, today: string) {
  if ("valid_from" in row) {
    if (row.cancelled_at) return "Cancelled";
    if (row.valid_until && row.valid_until < today) return "Ended";
    return row.valid_from > today ? "Scheduled" : "Active";
  }
  if (!row.active) return "Inactive";
  if ("must_change_password" in row) return row.must_change_password ? "Password due" : "Active";
  if (row.active_until && row.active_until < today) return "Ended";
  return row.active_from > today ? "Scheduled" : "Active";
}
export function describe(row: Row, data: Directory) {
  const site = (id: string) =>
    data.sites.find((s) => s.id === id)?.name ?? "Site outside this list";
  if ("vehicle_id" in row) {
    const vehicle = data.vehicles.find((v) => v.id === row.vehicle_id);
    const person = data.profiles.find((p) => p.id === row.supervisor_id);
    return [
      vehicle ? vehicleLabel(vehicle) : "Assigned vehicle",
      person?.display_name ?? "Supervisor",
      row.valid_from + " – " + (row.valid_until ?? "Ongoing"),
    ] as const;
  }
  if ("role" in row)
    return [
      row.display_name,
      row.employee_code ? row.employee_code + " · " + roleNames[row.role] : roleNames[row.role],
      row.site_memberships.map((s) => site(s.site_id)).join(", "),
    ] as const;
  const dates = row.active_from + " – " + (row.active_until ?? "Ongoing");
  if ("category" in row) {
    const parts = [
      row.asset_type ? assetTypeNames[row.asset_type] : "Vehicle",
      site(row.site_id),
      row.year_of_manufacture ? String(row.year_of_manufacture) : null,
      row.category !== "road" ? "checklist pending" : null,
    ].filter(Boolean);
    return [vehicleLabel(row), parts.join(" · "), dates] as const;
  }
  if ("employee_code" in row)
    return [row.display_name, row.employee_code + " · " + site(row.site_id), dates] as const;
  return [row.name, "Depot", dates] as const;
}
export type Write = (body: Change) => Promise<Result>;
