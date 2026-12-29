import { vehicles } from "../fleet/demo.ts";
import { colomboDay } from "../../lib/dates.ts";
import {
  categoryForAssetType,
  type Change,
} from "../../../supabase/functions/_shared/contracts.ts";
import { canManage, effective, type Directory, type Profile, type Row } from "./records.ts";

// Reproducible UI fixtures. No Supabase, passwords, storage or actual employees.
const id = (n: number) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
export function sampleDirectory(): Directory {
  const today = colomboDay(new Date());
  const active = { active: true, version: 1, active_from: today, active_until: null };
  return {
    sites: [{ ...active, id: id(1), name: "Demo depot" }],
    vehicles: vehicles.map((v, i) => ({
      ...active,
      id: id(i + 10),
      registration: v.id,
      fleet_code: "DEMO-V-0" + (i + 1),
      serial_no: null,
      year_of_manufacture: 2020 + (i % 5),
      asset_type: "truck" as const,
      identifier_status: "verified" as const,
      site_id: id(1),
      category: "road",
    })),
    drivers: [1, 2, 3].map((n) => ({
      ...active,
      id: id(20 + n),
      display_name: "Driver 0" + n,
      employee_code: "DEMO-D0" + n,
      site_id: id(1),
    })),
    profiles: [
      {
        id: id(2),
        role: "admin",
        display_name: "Administrator 01",
        employee_code: "DEMO-ADM-01",
        active: true,
        must_change_password: false,
        version: 1,
        site_memberships: [],
      },
      {
        id: id(3),
        role: "senior",
        display_name: "Senior executive 01",
        employee_code: "DEMO-SEN-01",
        active: true,
        must_change_password: false,
        version: 1,
        site_memberships: [],
      },
      {
        id: id(4),
        role: "junior",
        display_name: "Junior executive 01",
        employee_code: "DEMO-JUN-01",
        active: true,
        must_change_password: false,
        version: 1,
        site_memberships: [{ site_id: id(1) }],
      },
      {
        id: id(5),
        role: "supervisor",
        display_name: "Supervisor 01",
        employee_code: "DEMO-SUP-01",
        active: true,
        must_change_password: false,
        version: 1,
        site_memberships: [],
      },
      {
        id: id(6),
        role: "supervisor",
        display_name: "Supervisor 02",
        employee_code: "DEMO-SUP-02",
        active: true,
        must_change_password: false,
        version: 1,
        site_memberships: [],
      },
    ],
    assignments: vehicles.map((_, i) => ({
      id: id(30 + i),
      vehicle_id: id(10 + i),
      supervisor_id: id(5),
      valid_from: today,
      valid_until: null,
      cancelled_at: null,
      version: 1,
    })),
  };
}
function reject(reason: string): never {
  throw new Error(reason);
}
function prior<T extends Row>(rows: T[], target: string, version: number) {
  const row = rows.find((r) => r.id === target);
  if (!row || row.version !== version)
    return reject("The record changed. Reopen it and try again.");
  return row;
}
export function changeDemo(
  data: Directory,
  actor: Profile,
  change: Change,
  today = colomboDay(new Date()),
) {
  const copy = structuredClone(data);
  if (
    !actor.active ||
    actor.must_change_password ||
    !canManage(actor.role, "entity" in change ? change.entity : "profiles")
  )
    reject("Access denied.");
  const siteActive = (key: string) => copy.sites.some((site) => site.id === key && site.active);
  const usable = (a: Directory["assignments"][number]) =>
    !a.cancelled_at && (!a.valid_until || a.valid_until >= today);
  if (!("entity" in change)) {
    if ("scope" in change && change.scope.some((s) => !siteActive(s)))
      reject("Choose active sites.");
    if (change.action === "create") {
      const cleanEmail = change.email ?? null;
      const cleanCode = change.employeeCode ?? null;
      if (!cleanEmail && !cleanCode) {
        reject("Provide an individual email, an Employee ID, or both.");
      }
      if (cleanEmail && !cleanEmail.endsWith(".invalid"))
        reject("Use a fictional email ending in .invalid in the demo.");
      if (cleanCode && copy.profiles.some((p) => p.employee_code === cleanCode))
        reject("This Employee ID is in use.");
      copy.profiles.push({
        id: crypto.randomUUID(),
        role: change.role,
        display_name: change.displayName,
        employee_code: cleanCode,
        active: true,
        must_change_password: true,
        site_memberships: change.scope.map((site_id) => ({ site_id })),
        version: 1,
      });
    } else {
      const row = prior(copy.profiles, change.userId, change.version);
      if (row.id === actor.id || !row.active) reject("This account cannot be changed.");
      if (change.action === "change-role") {
        if (
          change.role !== "supervisor" &&
          copy.assignments.some((a) => a.supervisor_id === row.id && usable(a))
        )
          reject("Cancel active assignments first.");
        if (change.employeeCode !== undefined) {
          const nextCode = change.employeeCode ?? null;
          if (
            nextCode &&
            copy.profiles.some((p) => p.id !== row.id && p.employee_code === nextCode)
          ) {
            reject("This Employee ID is in use.");
          }
          row.employee_code = nextCode;
        }
        row.role = change.role;
        row.site_memberships = change.scope.map((site_id) => ({ site_id }));
      } else if (change.action === "disable") {
        row.active = false;
        row.site_memberships = [];
      } else row.must_change_password = true;
      row.version++;
    }
    return copy;
  }
  const old =
    change.action === "create"
      ? undefined
      : prior<Row>(copy[change.entity], change.id, change.version);
  const base = { id: old?.id ?? crypto.randomUUID(), version: (old?.version ?? 0) + 1 };
  if (change.entity === "assignments") {
    const item = old && "valid_from" in old ? old : undefined;
    if (item && !usable(item)) reject("This assignment has ended.");
    if (change.action === "cancel") {
      if (!item) return reject("Assignment not found.");
      item.cancelled_at = new Date().toISOString();
      item.version++;
      return copy;
    }
    const d = change.data;
    const valid_from = "validFrom" in d ? d.validFrom : item?.valid_from;
    const vehicle_id = "vehicleId" in d ? d.vehicleId : item?.vehicle_id;
    const supervisor_id = "supervisorId" in d ? d.supervisorId : item?.supervisor_id;
    if (!valid_from || !vehicle_id || !supervisor_id)
      return reject("Select a vehicle, supervisor and start date.");
    if (
      (!item && valid_from < today) ||
      (d.validUntil && (d.validUntil < valid_from || d.validUntil < today))
    )
      reject("Check the dates. Backdating is disabled.");
    if (!copy.profiles.some((p) => p.id === supervisor_id && p.active && p.role === "supervisor"))
      reject("Choose an active supervisor.");
    const v = copy.vehicles.find((v) => v.id === vehicle_id);
    const s = copy.sites.find((s) => s.id === v?.site_id);
    if (
      [v, s].some(
        (x) =>
          !x?.active ||
          x.active_from > valid_from ||
          (x.active_until && (!d.validUntil || x.active_until < d.validUntil)),
      )
    )
      reject("The site and vehicle must be active for the full assignment.");
    if (
      copy.assignments.some(
        (a) =>
          a.id !== item?.id &&
          a.vehicle_id === vehicle_id &&
          !a.cancelled_at &&
          (!a.valid_until || a.valid_until >= valid_from) &&
          (!d.validUntil || a.valid_from <= d.validUntil),
      )
    )
      reject("This vehicle already has an assignment for those dates.");
    const next = {
      ...base,
      vehicle_id,
      supervisor_id,
      valid_from,
      valid_until: d.validUntil,
      cancelled_at: null,
    };
    if (item) Object.assign(item, next);
    else copy.assignments.push(next);
    return copy;
  }
  const d = change.data;
  const dates = {
    ...base,
    active: d.active,
    active_from: d.activeFrom,
    active_until: d.activeUntil,
  };
  if ("siteId" in d && d.active && !siteActive(d.siteId)) reject("Choose an active site.");
  if ("name" in d) {
    if (copy.sites.some((x) => x.name === d.name && x.id !== base.id))
      reject("This site already exists.");
    const next = { ...dates, name: d.name };
    if (old) Object.assign(old, next);
    else copy.sites.push(next);
  } else if ("employeeCode" in d) {
    if (copy.drivers.some((x) => x.employee_code === d.employeeCode && x.id !== base.id))
      reject("This driver code is in use.");
    const next = {
      ...dates,
      display_name: d.displayName,
      employee_code: d.employeeCode,
      site_id: d.siteId,
    };
    if (old) Object.assign(old, next);
    else copy.drivers.push(next);
  } else {
    const reg = d.registration ?? null;
    const fcode = d.fleetCode ?? null;
    const sno = d.serialNo ?? null;
    const atype = d.assetType ?? "truck";
    const category = categoryForAssetType(atype);
    const idStatus =
      d.identifierStatus ?? (reg ? "verified" : sno ? "serial_only" : "pending_plate");
    if (reg && copy.vehicles.some((v) => v.id !== base.id && v.registration === reg))
      reject("Registration already exists.");
    if (fcode && copy.vehicles.some((v) => v.id !== base.id && v.fleet_code === fcode))
      reject("Fleet code already exists.");
    if (sno && copy.vehicles.some((v) => v.id !== base.id && v.serial_no === sno))
      reject("Serial number already exists.");
    if (
      old &&
      "category" in old &&
      copy.assignments.some(
        (a) =>
          a.vehicle_id === old.id &&
          usable(a) &&
          (!d.active ||
            d.siteId !== old.site_id ||
            d.activeFrom > a.valid_from ||
            (d.activeUntil && (!a.valid_until || d.activeUntil < a.valid_until)) ||
            (category !== "road" && old.category === "road")),
      )
    )
      reject("Close affected assignments first.");
    const next = {
      ...dates,
      registration: reg,
      fleet_code: fcode,
      serial_no: sno,
      year_of_manufacture: d.yearOfManufacture ?? null,
      asset_type: atype,
      identifier_status: idStatus,
      category,
      site_id: d.siteId,
    };
    if (old) Object.assign(old, next);
    else copy.vehicles.push(next);
  }
  return copy;
}

export function supervisorFleet(data: Directory, today = colomboDay(new Date())) {
  const supervisor = data.profiles.find((p) => p.id === id(5));
  if (!supervisor?.active || supervisor.role !== "supervisor" || supervisor.must_change_password)
    return [];
  const scope = data.assignments.filter(
    (a) => a.supervisor_id === supervisor.id && effective(a, today) === "Active",
  );
  return data.vehicles
    .filter(
      (v) =>
        (v.category === "road" || v.asset_type === "forklift" || v.asset_type === "loader") &&
        effective(v, today) === "Active" &&
        data.sites.some((s) => s.id === v.site_id && effective(s, today) === "Active") &&
        scope.some((a) => a.vehicle_id === v.id),
    )
    .map((v) => ({
      ...(vehicles.find((_, n) => v.id === id(10 + n)) ?? {
        kind: "box" as const,
        name: "Road vehicle",
        paint: "#0369a1",
        answered: 0,
        status: "Not started" as const,
      }),
      id: v.registration ?? v.serial_no ?? v.fleet_code ?? "Vehicle",
      site: data.sites.find((s) => s.id === v.site_id)?.name ?? "Unknown site",
    }));
}
