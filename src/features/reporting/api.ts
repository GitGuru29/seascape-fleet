import { z } from "zod";
import {
  buildReportCsv,
  reportRow,
  type RequeueRequest,
  type ScheduleCapture,
} from "../../../supabase/functions/_shared/reporting.ts";
import { defectStatus, type Role } from "../inspections/model.ts";

type Request = (path: string, body?: unknown, method?: string) => Promise<unknown>;

export const reportStatusSchema = z.enum(["all", "with_defects", "no_defects"]);
export type ReportStatus = z.infer<typeof reportStatusSchema>;

export const overviewSchema = z.object({
  today: z.iso.date(),
  dateFrom: z.iso.date(),
  dateTo: z.iso.date(),
  scheduleConfigured: z.boolean(),
  configuredSiteDays: z.int().nonnegative(),
  totalSiteDays: z.int().nonnegative(),
  expected: z.int().nonnegative(),
  exempt: z.int().nonnegative(),
  completed: z.int().nonnegative(),
  missing: z.int().nonnegative(),
  submitted: z.int().nonnegative(),
  missingVehicles: z.array(
    z.object({
      scheduleDate: z.iso.date(),
      vehicleId: z.uuid(),
      registration: z.string(),
      siteId: z.uuid(),
      siteName: z.string(),
    }),
  ),
  defects: z.object({
    open: z.int().nonnegative(),
    underReview: z.int().nonnegative(),
    resolved: z.int().nonnegative(),
    closed: z.int().nonnegative(),
    total: z.int().nonnegative(),
    openBacklog: z.int().nonnegative(),
  }),
  sync: z.object({
    pending: z.int().nonnegative(),
    attention: z.int().nonnegative(),
    synced: z.int().nonnegative(),
  }),
  scheduleDays: z.array(
    z.object({
      scheduleDate: z.iso.date(),
      siteId: z.uuid(),
      siteName: z.string(),
      dayType: z.enum(["operating", "weekend", "holiday", "exempt"]),
      note: z.string().nullable(),
      version: z.int().positive(),
    }),
  ),
  daily: z.array(
    z.object({
      date: z.iso.date(),
      scheduleConfigured: z.boolean(),
      dayTypes: z.array(z.string()),
      expected: z.int().nonnegative(),
      exempt: z.int().nonnegative(),
      completed: z.int().nonnegative(),
      missing: z.int().nonnegative(),
      submitted: z.int().nonnegative(),
      defectsRecorded: z.int().nonnegative(),
    }),
  ),
  sites: z.array(z.object({ id: z.uuid(), name: z.string(), active: z.boolean() })),
});
export type Overview = z.infer<typeof overviewSchema>;

export const defectRowSchema = z.object({
  id: z.uuid(),
  state: defectStatus,
  createdAt: z.string(),
  item: z.object({ label: z.string(), section: z.string() }),
  inspection: z.object({
    id: z.uuid(),
    reference: z.string().nullable(),
    date: z.iso.date(),
    registration: z.string(),
    site: z.string(),
    siteId: z.uuid(),
    supervisor: z.string(),
    state: z.enum(["draft", "submitted"]),
  }),
  response: z.object({ remarks: z.string().nullable() }).nullable(),
  events: z.array(
    z.object({
      state: defectStatus,
      actor: z.uuid(),
      note: z.string(),
      at: z.string(),
    }),
  ),
});
export type DefectRow = z.infer<typeof defectRowSchema>;

const alertSchema = z.object({
  percent: z.number(),
  level: z.enum(["normal", "warning_70", "high_85", "critical_95"]),
});
export const healthSchema = z.object({
  mode: z.enum(["mock", "google", "unconfigured"]),
  demoEnabled: z.boolean(),
  canRetry: z.boolean(),
  checkedAt: z.string(),
  queue: z.object({
    pending: z.int().nonnegative(),
    processing: z.int().nonnegative(),
    retry: z.int().nonnegative(),
    done: z.int().nonnegative(),
    dead: z.int().nonnegative(),
    oldestDueAt: z.string().nullable(),
    lagSeconds: z.int().nonnegative(),
    maxAttempts: z.int().nonnegative(),
    lastCompletedAt: z.string().nullable(),
    lastReconciledAt: z.string().nullable(),
  }),
  storage: z.object({
    readyPhotos: z.int().nonnegative(),
    reservedPhotos: z.int().nonnegative(),
    failedPhotos: z.int().nonnegative(),
    removedPhotos: z.int().nonnegative(),
    photoBytes: z.number().nonnegative(),
    orphanReviewPending: z.int().nonnegative(),
    dbBytes: z.number().nonnegative(),
    dbQuotaBytes: z.number().positive(),
    driveQuotaBytes: z.number().positive(),
    dbAlert: alertSchema,
    driveAlert: alertSchema,
  }),
  errorSummary: z.array(
    z.object({
      code: z.string().nullable(),
      count: z.int().nonnegative(),
      latestAt: z.string().nullable(),
    }),
  ),
  jobs: z.array(
    z.object({
      id: z.uuid(),
      inspectionId: z.uuid(),
      reference: z.string().nullable(),
      eventKind: z.string(),
      state: z.enum(["pending", "processing", "retry", "done", "dead"]),
      attempts: z.int().nonnegative(),
      nextAttemptAt: z.string(),
      lastError: z.string().nullable(),
      reconciling: z.boolean(),
      createdAt: z.string(),
    }),
  ),
  workbooks: z.array(
    z.object({
      period: z.string(),
      configured: z.boolean(),
      createdAt: z.string(),
    }),
  ),
});
export type HealthSnapshot = z.infer<typeof healthSchema>;

export const auditEntrySchema = z.object({
  id: z.union([z.number(), z.string()]),
  createdAt: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string().nullable(),
  actorId: z.string().nullable(),
  actorName: z.string(),
  actorRole: z.string().nullable(),
  metadata: z.unknown(),
});
export const auditPageSchema = z.object({
  entries: z.array(auditEntrySchema),
  hasNext: z.boolean(),
  page: z.int().nonnegative(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;
export type AuditPage = z.infer<typeof auditPageSchema>;

export type OverviewFilters = {
  dateFrom: string;
  dateTo: string;
  siteId?: string | undefined;
  vehicle?: string | undefined;
  status?: ReportStatus | undefined;
};
export type DefectFilters = {
  state?: "open" | "under_review" | "resolved" | "closed" | undefined;
  siteId?: string | undefined;
  vehicle?: string | undefined;
  page: number;
};
export type AuditFilters = {
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  action?: string | undefined;
  entityType?: string | undefined;
  page: number;
};
export type CsvExportResult = {
  csv: string;
  filename: string;
  rowCount: number;
  truncated: boolean;
  scheduleConfigured: boolean;
  expected: number;
  completed: number;
  missing: number;
};

export interface Reporting {
  role: Role;
  demo: boolean;
  overview: (filters: OverviewFilters) => Promise<Overview>;
  captureSchedule: (body: ScheduleCapture) => Promise<{ version: number }>;
  defects: (filters: DefectFilters) => Promise<DefectRow[]>;
  exportCsv: (filters: OverviewFilters) => Promise<CsvExportResult>;
  health: () => Promise<HealthSnapshot>;
  requeue: (jobId: string, idempotencyKey: string) => Promise<void>;
  audit: (filters: AuditFilters) => Promise<AuditPage>;
  vehiclesForSite: (siteId: string) => Promise<{ id: string; registration: string }[]>;
}

const csvResponseSchema = z.object({
  csv: z.string(),
  rowCount: z.number(),
  truncated: z.boolean(),
  scheduleConfigured: z.boolean(),
  expected: z.number(),
  completed: z.number(),
  missing: z.number(),
});

export function remoteReporting(request: Request, role: Role): Reporting {
  return {
    role,
    demo: false,
    async overview(filters) {
      const params = new URLSearchParams({ dateFrom: filters.dateFrom, dateTo: filters.dateTo });
      if (filters.siteId) params.set("siteId", filters.siteId);
      if (filters.vehicle?.trim()) params.set("vehicle", filters.vehicle.trim().toUpperCase());
      if (filters.status) params.set("status", filters.status);
      return overviewSchema.parse(await request("/functions/v1/executive-overview?" + params));
    },
    async captureSchedule(body) {
      return z
        .object({ version: z.int().positive() })
        .parse(await request("/functions/v1/schedule-snapshot", body));
    },
    async defects({ state, siteId, vehicle, page }) {
      const params = new URLSearchParams({
        select:
          "id,state,createdAt:created_at,item:checklist_items(label:label_en,section),inspection:inspections!inner(id,reference,date:inspection_date,registration:vehicle_registration_snapshot,site:site_name_snapshot,siteId:site_id,supervisor:supervisor_name_snapshot,state),response:inspection_responses(remarks),events:defect_events(state:new_state,actor:actor_id,note,at:created_at)",
        "inspection.state": "eq.submitted",
        order: "created_at.desc,id",
        "events.order": "created_at,id",
        limit: "26",
        offset: String(page * 25),
      });
      if (state) params.set("state", "eq." + state);
      if (siteId) params.set("inspection.site_id", "eq." + z.uuid().parse(siteId));
      if (vehicle?.trim()) {
        params.set(
          "inspection.vehicle_registration_snapshot",
          "eq." + vehicle.trim().toUpperCase(),
        );
      }
      return defectRowSchema.array().parse(await request("/rest/v1/defects?" + params));
    },
    async exportCsv(filters) {
      const body = {
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        ...(filters.siteId ? { siteId: filters.siteId } : {}),
        ...(filters.vehicle?.trim() ? { vehicle: filters.vehicle.trim().toUpperCase() } : {}),
        status: filters.status ?? "all",
      };
      const parsed = csvResponseSchema.parse(await request("/functions/v1/report-export", body));
      return {
        ...parsed,
        filename: `seascape-inspections-${filters.dateFrom}-to-${filters.dateTo}.csv`,
      };
    },
    async health() {
      return healthSchema.parse(await request("/functions/v1/integration-health"));
    },
    async requeue(jobId, idempotencyKey) {
      const payload: RequeueRequest = { action: "requeue", jobId, idempotencyKey };
      z.object({ requeued: z.boolean() }).parse(
        await request("/functions/v1/integration-health", payload),
      );
    },
    async audit(filters) {
      const params = new URLSearchParams({ page: String(filters.page) });
      if (filters.dateFrom) params.set("dateFrom", filters.dateFrom);
      if (filters.dateTo) params.set("dateTo", filters.dateTo);
      if (filters.action) params.set("action", filters.action);
      if (filters.entityType) params.set("entityType", filters.entityType);
      return auditPageSchema.parse(await request("/functions/v1/audit-log?" + params));
    },
    async vehiclesForSite(siteId) {
      return z
        .array(z.object({ id: z.uuid(), registration: z.string() }))
        .parse(
          await request(
            "/rest/v1/vehicles?select=id,registration&category=eq.road&active=eq.true&site_id=eq." +
              z.uuid().parse(siteId) +
              "&order=registration&limit=100",
          ),
        );
    },
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1_000_000) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1_000_000_000) return (bytes / 1_000_000).toFixed(2) + " MB";
  return (bytes / 1_000_000_000).toFixed(2) + " GB";
}

export function formatLag(seconds: number): string {
  if (seconds < 60) return seconds + "s";
  if (seconds < 3600) return Math.floor(seconds / 60) + "m";
  return Math.floor(seconds / 3600) + "h " + Math.floor((seconds % 3600) / 60) + "m";
}

export function triggerCsvDownload(csv: string, filename: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export { buildReportCsv, reportRow };
