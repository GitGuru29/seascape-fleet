import { z } from "zod";

export const role = z.enum(["supervisor", "junior", "senior", "admin"]);
export type Role = z.infer<typeof role>;
export const assetType = z.enum([
  "tipper",
  "prime_mover",
  "trailer",
  "truck",
  "forklift",
  "loader",
  "other",
]);
export type AssetType = z.infer<typeof assetType>;
export const identifierStatus = z.enum([
  "verified",
  "pending_plate",
  "serial_only",
]);
export type IdentifierStatus = z.infer<typeof identifierStatus>;
export function categoryForAssetType(
  type: AssetType,
): "road" | "trailer" | "equipment" {
  if (type === "trailer") return "trailer";
  if (type === "forklift" || type === "loader" || type === "other") {
    return "equipment";
  }
  return "road";
}
const name = z.string().trim().min(1).max(120);
export const employeeCode = z
  .string()
  .trim()
  .toUpperCase()
  .min(2)
  .max(64)
  .regex(
    /^[A-Z0-9][A-Z0-9._/-]*$/,
    "Use 2–64 letters, numbers, hyphens, dots, slashes or underscores (no spaces or @).",
  );
export const externalEmail = z
  .email()
  .trim()
  .toLowerCase()
  .max(254)
  .refine(
    (v) => !v.endsWith("@auth.seascape.invalid"),
    "Reserved internal address domain.",
  );
export const employeeSignIn = z.strictObject({
  employeeCode,
  password: z.string().min(1).max(128),
});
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
    email: externalEmail.nullable().optional(),
    employeeCode: employeeCode.nullable().optional(),
  }),
  z.strictObject({
    ...existing,
    ...roleFields,
    action: z.literal("change-role"),
    employeeCode: employeeCode.nullable().optional(),
  }),
  z.strictObject({ ...existing, action: z.literal("reset") }),
  z.strictObject({ ...existing, action: z.literal("disable") }),
]).refine(
  (v) => !("scope" in v) || ((v.role === "junior") === (v.scope.length > 0)),
  "Only junior executives require site access.",
).refine(
  (v) => v.action !== "create" || Boolean(v.email || v.employeeCode),
  "Provide an individual email, an Employee ID, or both.",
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
      registration: z.string().trim().toUpperCase().min(1).max(32).nullable()
        .optional(),
      fleetCode: z.string().trim().toUpperCase().min(2).max(32).nullable()
        .optional(),
      serialNo: z.string().trim().min(1).max(64).nullable().optional(),
      yearOfManufacture: z.int().min(1950).max(2100).nullable().optional(),
      assetType: assetType.optional(),
      identifierStatus: identifierStatus.optional(),
    }).refine(
      (v) => {
        const reg = v.registration ?? null;
        const serial = v.serialNo ?? null;
        const code = v.fleetCode ?? null;
        const status = v.identifierStatus ??
          (reg ? "verified" : serial ? "serial_only" : "pending_plate");
        if (!reg && !serial && !code) return false;
        if (status === "verified") return !!reg;
        if (status === "serial_only") return !!serial;
        return !!code;
      },
      "Provide a valid plate number, serial number or fleet code matching identifier status.",
    ),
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
