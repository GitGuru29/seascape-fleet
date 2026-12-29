import { z } from "zod";

const uuid = z.uuid();
const isoDate = z.iso.date();
const statusEnum = z.enum(["all", "with_defects", "no_defects"]);

export const maxReportSpanDays = 93;

export function dateSpanDays(dateFrom: string, dateTo: string): number {
  const start = Date.parse(dateFrom + "T00:00:00Z");
  const end = Date.parse(dateTo + "T00:00:00Z");
  if (!Number.isFinite(start) || !Number.isFinite(end)) return -1;
  return Math.floor((end - start) / 86_400_000) + 1;
}

function validRange(
  v: { dateFrom?: string | undefined; dateTo?: string | undefined },
) {
  if (!v.dateFrom || !v.dateTo) return true;
  const span = dateSpanDays(v.dateFrom, v.dateTo);
  return span >= 1 && span <= maxReportSpanDays;
}

export const overviewQuery = z.strictObject({
  dateFrom: isoDate.optional(),
  dateTo: isoDate.optional(),
  siteId: uuid.optional(),
  vehicle: z.string().trim().max(32).optional(),
  status: statusEnum.optional(),
}).refine(
  (v) =>
    (!v.dateFrom && !v.dateTo) || (!!v.dateFrom && !!v.dateTo && validRange(v)),
  "Choose a date range up to 93 days.",
);

export const reportRequest = z.strictObject({
  dateFrom: isoDate,
  dateTo: isoDate,
  siteId: uuid.nullable().optional(),
  vehicle: z.string().trim().max(32).optional(),
  status: statusEnum.optional(),
}).refine(validRange, "Choose a date range up to 93 days.");

export const scheduleCapture = z.strictObject({
  scheduleDate: isoDate,
  siteId: uuid,
  dayType: z.enum(["operating", "weekend", "holiday", "exempt"]),
  note: z.string().trim().max(500).nullable(),
  expectedVersion: z.int().positive().nullable().optional(),
  exemptions: z.array(
    z.strictObject({
      vehicleId: uuid,
      reason: z.string().trim().min(1).max(500),
    }),
  ).max(200).refine((list) =>
    new Set(list.map((e) => e.vehicleId)).size === list.length
  ),
  idempotencyKey: uuid,
}).refine(
  (v) => v.dayType === "operating" || (!!v.note && v.note.trim().length > 0),
  "Provide a reason for non-operating days.",
);

export const auditQuery = z.strictObject({
  dateFrom: isoDate.optional(),
  dateTo: isoDate.optional(),
  action: z.string().trim().max(80).regex(/^[a-z0-9._-]*$/).optional(),
  entityType: z.enum([
    "profile",
    "sites",
    "vehicles",
    "drivers",
    "assignments",
    "inspection",
    "defect",
    "template",
    "photo",
    "sync_job",
    "schedule_day",
    "report",
  ]).optional(),
  actorId: uuid.optional(),
  page: z.string().regex(/^\d{1,5}$/).optional(),
}).refine(validRange, "Choose a valid date range up to 93 days.");

export const requeueRequest = z.strictObject({
  action: z.literal("requeue"),
  jobId: uuid,
  idempotencyKey: uuid,
});

export const reportRow = z.object({
  reference: z.string(),
  inspectionDate: isoDate,
  submittedAt: z.string(),
  registration: z.string(),
  site: z.string(),
  supervisor: z.string(),
  driver: z.string(),
  mileageKm: z.int().nullable(),
  template: z.string(),
  status: z.string(),
  defectCount: z.int().nonnegative(),
  openDefectCount: z.int().nonnegative(),
  correctionCount: z.int().nonnegative(),
  syncStatus: z.string(),
  attested: z.boolean(),
  additionalRemarks: z.string(),
});
export type ReportRow = z.infer<typeof reportRow>;

export const reportHeaders = [
  "Reference",
  "Inspection Date",
  "Submitted At (UTC)",
  "Vehicle",
  "Site",
  "Supervisor",
  "Driver",
  "Odometer (km)",
  "Checklist",
  "Status",
  "Defects",
  "Open Defects",
  "Corrections",
  "Sync Status",
  "Attested",
  "Additional Remarks",
] as const;

export function csvCell(
  value: string | number | boolean | null | undefined,
): string {
  if (value === null || value === undefined) return '""';
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return '""';
    return value < 0 ? `"'${String(value)}"` : String(value);
  }
  if (typeof value === "boolean") return value ? '"Yes"' : '"No"';
  const str = String(value);
  // Neutralize formula triggers (=, +, -, @, tab, CR, LF) including after whitespace or BOM.
  const neutralized =
    /^[\s\u00A0\uFEFF\u200B]*[=+\-@\t\r\n]/.test(str) || /^[\t\r\n]/.test(str)
      ? "'" + str
      : str;
  return `"${neutralized.replaceAll('"', '""')}"`;
}

export function buildReportCsv(rows: readonly ReportRow[]): string {
  const lines = [reportHeaders.map((h) => csvCell(h)).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.reference,
        r.inspectionDate,
        r.submittedAt,
        r.registration,
        r.site,
        r.supervisor,
        r.driver,
        r.mileageKm,
        r.template,
        r.status,
        r.defectCount,
        r.openDefectCount,
        r.correctionCount,
        r.syncStatus,
        r.attested,
        r.additionalRemarks,
      ].map((cell) => csvCell(cell)).join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}

export type AlertLevel = "normal" | "warning_70" | "high_85" | "critical_95";
export function storageAlertLevel(usedBytes: number, quotaBytes: number): {
  percent: number;
  level: AlertLevel;
} {
  if (quotaBytes <= 0 || usedBytes <= 0) return { percent: 0, level: "normal" };
  const percent = Math.min(
    999,
    Math.round((usedBytes / quotaBytes) * 1000) / 10,
  );
  const level: AlertLevel = percent >= 95
    ? "critical_95"
    : percent >= 85
    ? "high_85"
    : percent >= 70
    ? "warning_70"
    : "normal";
  return { percent, level };
}

export type ScheduleCapture = z.infer<typeof scheduleCapture>;
export type ReportRequest = z.infer<typeof reportRequest>;
export type RequeueRequest = z.infer<typeof requeueRequest>;
