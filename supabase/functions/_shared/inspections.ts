import { z } from "zod";
const uuid = z.uuid();
const revision = z.int().positive().max(2147483647);
const text = z.string().trim().min(1).max(2000);
const code = z.string().trim().min(1).max(120);
export const answer = z.enum(["ok", "defect", "na"]);
export const shift = z.enum(["day", "night"]);
export const header = z.strictObject({
  driverId: uuid.nullable(),
  mileageKm: z.int().min(0).max(2147483647).nullable(),
  additionalRemarks: z.string().trim().max(4000),
  attested: z.boolean(),
  shift: shift.optional(),
  meterHours: z.number().min(0).max(9999999.9).nullable().optional(),
  fuelLevel: z.int().min(0).max(4).nullable().optional(),
  technicianName: z.string().trim().max(120).nullable().optional(),
});
export const response = z.strictObject({
  itemId: uuid,
  answer,
  remarks: z.string().trim().max(2000),
})
  .refine((r) => r.answer !== "defect" || !!r.remarks, "Describe the defect.");
export const create = z.strictObject({
  action: z.literal("create"),
  vehicleId: uuid,
  clientDraftId: uuid,
});
export const save = z.strictObject({
  id: uuid,
  expectedVersion: revision,
  header,
  answers: z.array(response).max(100).refine((a) =>
    new Set(a.map((r) => r.itemId)).size === a.length
  ),
});
export const submit = z.strictObject({
  draftId: uuid,
  expectedVersion: revision,
});
export const review = z.strictObject({
  defectId: uuid,
  newState: z.enum(["under_review", "resolved", "closed"]),
  note: text,
  idempotencyKey: uuid,
});
export const correct = z.strictObject({
  inspectionId: uuid,
  reason: text,
  correction: z.strictObject({
    additionalRemarks: z.string().trim().min(1).max(4000),
  }),
  idempotencyKey: uuid,
});
export const publish = z.strictObject({
  category: z.literal("road"),
  code: z.literal("demo-road"),
  title: code,
  basedOnVersion: revision,
  items: z.array(
    z.strictObject({
      code: code.regex(/^[a-z0-9_.]+$/),
      section: code,
      labelEn: code,
      labelSi: code.nullable(),
      required: z.boolean(),
      allowNa: z.boolean(),
      photoRequiredOnDefect: z.boolean(),
    }),
  ).min(1).max(100)
    .refine((items) => new Set(items.map((k) => k.code)).size === items.length),
});
export const inspectionRoutes = {
  "inspection-draft": { schema: create, rpc: "create_draft" },
  "submit-inspection": { schema: submit, rpc: "finalize_inspection" },
  "defect-update": { schema: review, rpc: "review_defect" },
  correction: { schema: correct, rpc: "append_correction" },
  "template-publish": { schema: publish, rpc: "publish_template" },
} as const;
export type InspectionRoute = keyof typeof inspectionRoutes;
export type Header = z.infer<typeof header>;
export type Answer = z.infer<typeof response>;
export type Save = z.infer<typeof save>;
export type Review = z.infer<typeof review>;
export type Correction = z.infer<typeof correct>;
