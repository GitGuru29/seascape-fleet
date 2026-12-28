import { z } from "zod";

export const role = z.enum(["supervisor", "junior", "senior", "admin"]);
export type Role = z.infer<typeof role>;
const name = z.string().trim().min(1).max(120);
const uuid = z.uuid();
const version = z.int().positive();
const scope = z.array(uuid).max(100).refine((v) =>
  new Set(v).size === v.length
);
const key = { idempotencyKey: uuid };
const existing = { ...key, userId: uuid, version };
const roleFields = { role, scope };
export const accounts = z.discriminatedUnion("action", [
  z.strictObject({
    ...key,
    ...roleFields,
    action: z.literal("create"),
    displayName: name,
    email: z.email().max(254),
  }),
  z.strictObject({
    ...existing,
    ...roleFields,
    action: z.literal("change-role"),
  }),
  z.strictObject({ ...existing, action: z.literal("reset") }),
  z.strictObject({ ...existing, action: z.literal("disable") }),
]).refine(
  (v) => !("scope" in v) || ((v.role === "junior") === (v.scope.length > 0)),
  "Only junior executives require site access.",
);
export const password = z.strictObject({
  temporaryPassword: z.string().min(1).max(128),
  newPassword: z.string().min(12).max(128)
    .refine((s) =>
      s.trim().length >= 12 && new TextEncoder().encode(s).length <= 72
    ),
}).refine(
  (v) => v.temporaryPassword !== v.newPassword,
  "Choose a different password.",
);

const date = z.iso.date();
const activeDates = {
  active: z.boolean(),
  activeFrom: date,
  activeUntil: date.nullable(),
};
const siteId = uuid;
const directory = z.discriminatedUnion("entity", [
  z.strictObject({
    entity: z.literal("vehicles"),
    data: z.strictObject({
      ...activeDates,
      siteId,
      registration: z.string().trim().toUpperCase().min(1).max(32),
    }),
  }),
  z.strictObject({
    entity: z.literal("drivers"),
    data: z.strictObject({
      ...activeDates,
      siteId,
      employeeCode: z.string().trim().min(1).max(64),
      displayName: name,
    }),
  }),
  z.strictObject({
    entity: z.literal("sites"),
    data: z.strictObject({ ...activeDates, name }),
  }),
]);
const create = z.strictObject({ ...key, action: z.literal("create") });
const update = z.strictObject({
  ...key,
  id: uuid,
  version,
  action: z.literal("update"),
});
const directoryActions = directory.options.flatMap((option) => [
  create.extend(option.shape),
  update.extend(option.shape),
]);
export const fleet = z.union([
  ...directoryActions,
  create.extend({
    entity: z.literal("assignments"),
    data: z.strictObject({
      vehicleId: uuid,
      supervisorId: uuid,
      validFrom: date,
      validUntil: date.nullable(),
    }),
  }),
  update.extend({
    entity: z.literal("assignments"),
    data: z.strictObject({ validUntil: date.nullable() }),
  }),
  z.strictObject({
    ...key,
    id: uuid,
    version,
    entity: z.literal("assignments"),
    action: z.literal("cancel"),
  }),
]).refine((v) => {
  if (!("data" in v)) return true;
  const d = v.data;
  if ("activeUntil" in d) {
    return !d.activeUntil || d.activeUntil >= d.activeFrom;
  }
  return !("validFrom" in d) || !d.validUntil || d.validUntil >= d.validFrom;
}, "End date must be on or after the start.");
export type AccountWrite = z.infer<typeof accounts>;
export type FleetWrite = z.infer<typeof fleet>;
export type Change = AccountWrite | FleetWrite;
