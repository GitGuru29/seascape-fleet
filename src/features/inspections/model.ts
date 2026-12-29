import type { Evidence, Photo } from "../evidence/api.ts";
import { z } from "zod";
import {
  answer,
  type Header,
  type Answer,
  type Save,
  type Review,
  type Correction,
} from "../../../supabase/functions/_shared/inspections.ts";
import type { Role } from "../../../supabase/functions/_shared/contracts.ts";
export type { Header, Answer, Save, Review, Correction, Role };
export const answerStyle = z.enum(["ok_defect_na", "good_bad_na", "yes_no_na"]);
export const meterType = z.enum(["km", "hours", "none"]);
export type AnswerStyle = z.infer<typeof answerStyle>;
export type MeterType = z.infer<typeof meterType>;
export const choices = { ok: "OK", defect: "Defect", na: "N/A" } as const;
export const fuelLabels = ["E (Empty)", "¼", "½", "¾", "F (Full)"] as const;
export function choiceLabels(style: AnswerStyle = "ok_defect_na", invertPolarity = false) {
  if (style === "good_bad_na") return { ok: "Good", defect: "Bad", na: "N/A" } as const;
  if (style === "yes_no_na") {
    return invertPolarity
      ? ({ ok: "No (N)", defect: "Yes (Y)", na: "N/A" } as const)
      : ({ ok: "Yes (Y)", defect: "No (N)", na: "N/A" } as const);
  }
  return choices;
}
export const defectStatus = z.enum(["open", "under_review", "resolved", "closed"]);
export const stateNames = {
  open: "Open",
  under_review: "Under review",
  resolved: "Resolved",
  closed: "Closed",
};
export const nextState = {
  open: "under_review",
  under_review: "resolved",
  resolved: "closed",
  closed: null,
} as const;
const id = z.uuid();
const text = z.string();
export const line = z.object({
  id,
  vehicleId: id,
  registration: text,
  site: text,
  date: z.iso.date(),
  supervisor: text,
  reference: text.nullable(),
  submittedAt: text.nullable(),
  state: z.enum(["draft", "submitted"]),
});
export const item = z.object({
  id,
  code: text,
  section: text,
  label: text,
  labelSi: text.nullable(),
  required: z.boolean(),
  allowNa: z.boolean(),
  photoRequired: z.boolean(),
  invertPolarity: z.boolean().default(false),
  reviewNote: text.nullable().optional(),
  position: z.int(),
});
export const record = line.extend({
  siteId: id,
  driverId: id.nullable(),
  driver: text.nullable(),
  mileageKm: z.int().nullable(),
  shift: z.enum(["day", "night"]).default("day"),
  meterHours: z.number().nullable().optional(),
  fuelLevel: z.int().min(0).max(4).nullable().optional(),
  technicianName: text.nullable().optional(),
  additionalRemarks: text.nullable(),
  attested: z.boolean(),
  version: z.int(),
  updatedAt: text,
  template: z.object({
    code: text.optional(),
    title: text.optional(),
    answerStyle: answerStyle.default("ok_defect_na"),
    meterType: meterType.default("km"),
    version: z.int(),
    items: z.array(item).min(1).max(100),
  }),
  answers: z.array(z.object({ itemId: id, answer, remarks: text.nullable() })),
  defects: z.array(
    z.object({
      id,
      itemId: id,
      state: defectStatus,
      events: z.array(z.object({ state: defectStatus, actor: id, note: text, at: text })),
    }),
  ),
  corrections: z.array(
    z.object({
      id,
      actor: id,
      reason: text,
      correction: z.object({ additionalRemarks: text }),
      at: text,
    }),
  ),
});
export const receipt = z.object({
  id,
  reference: text.min(1),
  submittedAt: text,
  syncStatus: text,
});
export const revision = z.object({ draftVersion: z.int(), updatedAt: text });
export const driver = z.object({ id, name: text });
export type Receipt = z.infer<typeof receipt>;
export type Inspection = z.infer<typeof record>;
export type Line = z.infer<typeof line>;
export type Item = z.infer<typeof item>;
export type Driver = z.infer<typeof driver>;
export type Filters = { date: string; vehicle: string; page: number };
export type Entry = {
  id: string;
  registration: string;
  site: string;
  inspectionId?: string;
  status: "Not started" | "In progress" | "Submitted";
  answered: number;
};
export interface Inspections {
  evidence: Evidence;
  role: Role;
  demo: boolean;
  today: (page: number) => Promise<Entry[]>;
  history: (filters: Filters) => Promise<Line[]>;
  detail: (id: string) => Promise<Inspection>;
  drivers: (siteId: string, page: number) => Promise<Driver[]>;
  create: (vehicleId: string, clientDraftId: string) => Promise<string>;
  save: (body: Save) => Promise<z.infer<typeof revision>>;
  submit: (id: string, version: number) => Promise<Receipt>;
  review: (body: Review) => Promise<void>;
  correct: (body: Correction) => Promise<void>;
}
export class InspectionError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
export function message(error: unknown) {
  return error instanceof Error && !(error instanceof z.ZodError)
    ? error.message
    : "Unable to read the inspection. Try again.";
}
export function timestamp(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Colombo",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
export function problems(
  items: Item[],
  header: Header,
  answers: Answer[],
  submit: boolean,
  photos: Photo[] = [],
) {
  const issues: { title: string; target: string }[] = [];
  const add = (title: string, target: string) => issues.push({ title, target });
  if (submit && !header.driverId) add("Choose a driver.", "driver");
  if (
    header.mileageKm !== null &&
    (!Number.isInteger(header.mileageKm) || header.mileageKm < 0 || header.mileageKm > 2147483647)
  )
    add("Enter whole kilometres or leave the reading blank.", "odometer");
  if (
    header.meterHours !== undefined &&
    header.meterHours !== null &&
    (!Number.isFinite(header.meterHours) || header.meterHours < 0 || header.meterHours > 9999999.9)
  )
    add("Enter valid hour-meter reading or leave it blank.", "meter-hours");
  for (const k of items) {
    const response = answers.find((a) => a.itemId === k.id);
    if (!response && k.required && submit) add("Answer " + k.label, k.id);
    if (response?.answer === "na" && !k.allowNa) add("N/A is unavailable for " + k.label, k.id);
    if (response?.answer === "defect") {
      if (!response.remarks.trim()) add("Describe the defect for " + k.label, k.id);
      if (
        submit &&
        k.photoRequired &&
        !photos.some((p) => p.status === "ready" && p.itemId === k.id)
      )
        add("Evidence required for " + k.label, k.id);
    }
  }
  if (submit && !header.attested) add("Confirm you performed this inspection.", "attestation");
  return issues;
}
