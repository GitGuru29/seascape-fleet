import {
  buildReportCsv,
  dateSpanDays,
  scheduleCapture,
  storageAlertLevel,
} from "../../../supabase/functions/_shared/reporting.ts";
import { colomboDay } from "../../lib/dates.ts";
import { effective, type Directory } from "../administration/records.ts";
import { filesFor, type demoMedia } from "../evidence/demo.ts";
import type { Inspection, Role } from "../inspections/model.ts";
import type { AuditEntry, DefectRow, Overview, Reporting } from "./api.ts";

function sanitizeDemoMetadata(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (depth > 4) return "[truncated]";
  if (Array.isArray(value))
    return value.slice(0, 25).map((v) => sanitizeDemoMetadata(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
      out[k] =
        /(password|secret|token|email|cookie|credential|refresh|apikey|drive|spreadsheet|lease|worker)/i.test(
          k,
        )
          ? "[redacted]"
          : sanitizeDemoMetadata(v, depth + 1);
    }
    return out;
  }
  return value;
}

type MediaStore = ReturnType<typeof demoMedia>;
type ScheduleDayRecord = {
  scheduleDate: string;
  siteId: string;
  siteName: string;
  dayType: "operating" | "weekend" | "holiday" | "exempt";
  note: string | null;
  version: number;
};
type SnapshotRecord = {
  scheduleDate: string;
  siteId: string;
  siteName: string;
  vehicleId: string;
  registration: string;
  expected: boolean;
  exemptReason: string | null;
};
type DemoJob = {
  id: string;
  inspectionId: string;
  reference: string | null;
  eventKind: string;
  state: "dead" | "retry" | "done";
  attempts: number;
  nextAttemptAt: string;
  lastError: string | null;
  reconciling: boolean;
  createdAt: string;
};

export type ReportingStore = {
  scheduleDays: ScheduleDayRecord[];
  snapshots: SnapshotRecord[];
  audit: AuditEntry[];
  nextAuditId: number;
  jobs: DemoJob[];
};

export function createReportingStore(data: Directory): ReportingStore {
  const now = new Date().toISOString();
  const admin = data.profiles.find((p) => p.role === "admin");
  const senior = data.profiles.find((p) => p.role === "senior");
  const supervisor = data.profiles.find((p) => p.role === "supervisor");
  return {
    scheduleDays: [],
    snapshots: [],
    nextAuditId: 5,
    jobs: [],
    audit: [
      {
        id: 4,
        createdAt: now,
        action: "inspection.submit",
        entityType: "inspection",
        entityId: data.vehicles[4]?.id ?? null,
        actorId: supervisor?.id ?? null,
        actorName: supervisor?.display_name ?? "Supervisor 01",
        actorRole: "supervisor",
        metadata: { sample: true, note: "Synthetic submitted road check" },
      },
      {
        id: 3,
        createdAt: now,
        action: "fleet.create",
        entityType: "vehicles",
        entityId: data.vehicles[0]?.id ?? null,
        actorId: senior?.id ?? null,
        actorName: senior?.display_name ?? "Senior executive 01",
        actorRole: "senior",
        metadata: { sample: true, registration: data.vehicles[0]?.registration ?? "DEMO-001" },
      },
      {
        id: 2,
        createdAt: now,
        action: "account.create",
        entityType: "profile",
        entityId: supervisor?.id ?? null,
        actorId: admin?.id ?? null,
        actorName: admin?.display_name ?? "Administrator 01",
        actorRole: "admin",
        metadata: { sample: true, role: "supervisor", provisional: true },
      },
      {
        id: 1,
        createdAt: now,
        action: "template.publish",
        entityType: "template",
        entityId: null,
        actorId: null,
        actorName: "System",
        actorRole: null,
        metadata: { sample: true, code: "demo-road", version: 1, demoOnly: true },
      },
    ],
  };
}

function listDates(dateFrom: string, dateTo: string): string[] {
  const days: string[] = [];
  const cursor = new Date(dateFrom + "T00:00:00Z");
  const end = new Date(dateTo + "T00:00:00Z");
  while (cursor <= end && days.length < 93) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export function sampleReporting(
  data: Directory,
  records: Inspection[],
  media: MediaStore,
  store: ReportingStore,
  role: Role,
): Reporting {
  const actor = data.profiles.find((p) => p.role === role && p.active && !p.must_change_password);
  function deny(msg: string): never {
    throw new Error(msg);
  }
  const pushAudit = (
    action: string,
    entityType: string,
    entityId: string | null,
    metadata: unknown,
  ) => {
    store.audit.unshift({
      id: store.nextAuditId++,
      createdAt: new Date().toISOString(),
      action,
      entityType,
      entityId,
      actorId: actor?.id ?? null,
      actorName: actor?.display_name ?? "System",
      actorRole: actor?.role ?? null,
      metadata: sanitizeDemoMetadata(metadata),
    });
  };
  const allowedSiteIds = () =>
    role === "junior"
      ? (actor?.site_memberships.map((m) => m.site_id) ?? [])
      : data.sites.map((s) => s.id);
  const inScope = (siteId: string, requested?: string) => {
    const allowed = allowedSiteIds();
    if (requested && !allowed.includes(requested)) deny("Access denied for that site.");
    if (requested) return siteId === requested;
    return role !== "junior" || allowed.includes(siteId);
  };

  return {
    role,
    demo: true,
    async overview(filters): Promise<Overview> {
      if (role === "supervisor") deny("Executive access required.");
      const span = dateSpanDays(filters.dateFrom, filters.dateTo);
      if (span < 1 || span > 93) deny("Choose a date range up to 93 days.");
      const today = colomboDay(new Date());
      const vehicleFilter = filters.vehicle?.trim().toUpperCase() || "";
      const status = filters.status ?? "all";
      const sites = data.sites
        .filter((s) => role !== "junior" || allowedSiteIds().includes(s.id))
        .map((s) => ({ id: s.id, name: s.name, active: s.active }));
      const activeSitesInScope = sites.filter(
        (s) => s.active && inScope(s.id, filters.siteId),
      ).length;
      const totalSiteDays = activeSitesInScope * span;
      const scheduleDays = store.scheduleDays.filter(
        (sd) =>
          sd.scheduleDate >= filters.dateFrom &&
          sd.scheduleDate <= filters.dateTo &&
          inScope(sd.siteId, filters.siteId),
      );
      const dayTypeByKey = new Map(
        scheduleDays.map((sd) => [sd.scheduleDate + ":" + sd.siteId, sd.dayType]),
      );
      const scopedSnaps = store.snapshots.filter(
        (snap) =>
          snap.scheduleDate >= filters.dateFrom &&
          snap.scheduleDate <= filters.dateTo &&
          inScope(snap.siteId, filters.siteId) &&
          (!vehicleFilter || snap.registration === vehicleFilter),
      );
      const submittedAll = records.filter(
        (r) =>
          r.state === "submitted" &&
          r.date >= filters.dateFrom &&
          r.date <= filters.dateTo &&
          inScope(r.siteId, filters.siteId) &&
          (!vehicleFilter || r.registration === vehicleFilter),
      );
      const submittedFiltered = submittedAll.filter((r) =>
        status === "with_defects"
          ? r.defects.length > 0
          : status === "no_defects"
            ? r.defects.length === 0
            : true,
      );
      const expectedSnaps = scopedSnaps.filter(
        (s) => s.expected && dayTypeByKey.get(s.scheduleDate + ":" + s.siteId) === "operating",
      );
      const completedSnaps = expectedSnaps.filter((s) =>
        submittedAll.some((r) => r.date === s.scheduleDate && r.vehicleId === s.vehicleId),
      );
      const missingVehicles = expectedSnaps
        .filter(
          (s) =>
            !submittedAll.some((r) => r.date === s.scheduleDate && r.vehicleId === s.vehicleId),
        )
        .slice(0, 50)
        .map(({ scheduleDate, vehicleId, registration, siteId, siteName }) => ({
          scheduleDate,
          vehicleId,
          registration,
          siteId,
          siteName,
        }));
      const allDefects = submittedAll.flatMap((r) => r.defects);
      const openBacklog = records
        .filter((r) => r.state === "submitted" && inScope(r.siteId, filters.siteId))
        .flatMap((r) => r.defects)
        .filter((d) => d.state === "open" || d.state === "under_review").length;
      const syncStates = submittedAll.map((r) => media.status.get(r.id) ?? "pending");
      const extraAttention = store.jobs.filter((j) => j.state === "dead").length;
      const extraRetry = store.jobs.filter((j) => j.state === "retry").length;
      const daily = listDates(filters.dateFrom, filters.dateTo)
        .reverse()
        .map((date) => {
          const dayHeaders = scheduleDays.filter((sd) => sd.scheduleDate === date);
          const dayExpected = expectedSnaps.filter((s) => s.scheduleDate === date);
          const dayExempt = scopedSnaps.filter((s) => s.scheduleDate === date && !s.expected);
          const dayCompleted = dayExpected.filter((s) =>
            submittedAll.some((r) => r.date === date && r.vehicleId === s.vehicleId),
          );
          const daySubmitted = submittedFiltered.filter((r) => r.date === date);
          return {
            date,
            scheduleConfigured: dayHeaders.length > 0,
            dayTypes: [...new Set(dayHeaders.map((h) => h.dayType))],
            expected: dayExpected.length,
            exempt: dayExempt.length,
            completed: dayCompleted.length,
            missing: Math.max(0, dayExpected.length - dayCompleted.length),
            submitted: daySubmitted.length,
            defectsRecorded: daySubmitted.reduce((sum, r) => sum + r.defects.length, 0),
          };
        });

      return {
        today,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        scheduleConfigured: totalSiteDays > 0 && scheduleDays.length >= totalSiteDays,
        configuredSiteDays: scheduleDays.length,
        totalSiteDays,
        expected: expectedSnaps.length,
        exempt: scopedSnaps.filter((s) => !s.expected).length,
        completed: completedSnaps.length,
        missing: Math.max(0, expectedSnaps.length - completedSnaps.length),
        submitted: submittedFiltered.length,
        missingVehicles,
        defects: {
          open: allDefects.filter((d) => d.state === "open").length,
          underReview: allDefects.filter((d) => d.state === "under_review").length,
          resolved: allDefects.filter((d) => d.state === "resolved").length,
          closed: allDefects.filter((d) => d.state === "closed").length,
          total: allDefects.length,
          openBacklog,
        },
        sync: {
          pending: syncStates.filter((s) => s === "pending").length + extraRetry,
          attention: syncStates.filter((s) => s === "attention").length + extraAttention,
          synced: syncStates.filter((s) => s === "synced").length,
        },
        scheduleDays,
        daily,
        sites,
      };
    },
    async captureSchedule(input) {
      if (role !== "admin" && role !== "senior") deny("Senior or administrator access required.");
      const parsed = scheduleCapture.parse(input);
      const today = colomboDay(new Date());
      if (parsed.scheduleDate < today) deny("Backdated schedule changes are disabled.");
      const site = data.sites.find((s) => s.id === parsed.siteId);
      if (!site) deny("Choose a valid site.");
      const prior = store.scheduleDays.find(
        (sd) => sd.scheduleDate === parsed.scheduleDate && sd.siteId === parsed.siteId,
      );
      if (!prior && parsed.expectedVersion) deny("Schedule changed. Reload and try again.");
      if (prior && prior.version !== parsed.expectedVersion)
        deny("Schedule changed. Reload and try again.");
      const version = (prior?.version ?? 0) + 1;
      if (prior) Object.assign(prior, { dayType: parsed.dayType, note: parsed.note, version });
      else
        store.scheduleDays.push({
          scheduleDate: parsed.scheduleDate,
          siteId: site.id,
          siteName: site.name,
          dayType: parsed.dayType,
          note: parsed.note,
          version,
        });
      store.snapshots = store.snapshots.filter(
        (s) => !(s.scheduleDate === parsed.scheduleDate && s.siteId === parsed.siteId),
      );
      let expectedCount = 0;
      let exemptCount = 0;
      if (parsed.dayType === "operating") {
        const vehicles = data.vehicles.filter(
          (v) =>
            v.site_id === site.id &&
            v.category === "road" &&
            effective(v, parsed.scheduleDate) === "Active",
        );
        for (const v of vehicles) {
          const label = v.registration ?? v.serial_no ?? v.fleet_code ?? "Vehicle";
          const ex = parsed.exemptions.find((e) => e.vehicleId === v.id);
          store.snapshots.push({
            scheduleDate: parsed.scheduleDate,
            siteId: site.id,
            siteName: site.name,
            vehicleId: v.id,
            registration: label,
            expected: !ex,
            exemptReason: ex?.reason ?? null,
          });
          if (ex) exemptCount++;
          else expectedCount++;
        }
      }
      pushAudit("schedule.capture", "schedule_day", site.id, {
        scheduleDate: parsed.scheduleDate,
        dayType: parsed.dayType,
        version,
        expectedCount,
        exemptCount,
      });
      return { version };
    },
    async defects({ state, siteId, vehicle, page }): Promise<DefectRow[]> {
      if (role === "supervisor") deny("Executive access required.");
      const reg = vehicle?.trim().toUpperCase() || "";
      const list = records
        .filter(
          (r) =>
            r.state === "submitted" &&
            inScope(r.siteId, siteId) &&
            (!reg || r.registration === reg),
        )
        .flatMap((r) =>
          r.defects
            .filter((d) => !state || d.state === state)
            .map((d) => {
              const item = r.template.items.find((k) => k.id === d.itemId);
              const ans = r.answers.find((a) => a.itemId === d.itemId);
              return {
                id: d.id,
                state: d.state,
                createdAt: r.submittedAt!,
                item: {
                  label: item?.label ?? "Checklist item",
                  section: item?.section ?? "General",
                },
                inspection: {
                  id: r.id,
                  reference: r.reference,
                  date: r.date,
                  registration: r.registration,
                  site: r.site,
                  siteId: r.siteId,
                  supervisor: r.supervisor,
                  state: r.state,
                },
                response: { remarks: ans?.remarks ?? null },
                events: structuredClone(d.events),
              };
            }),
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
      return list.slice(page * 25, page * 25 + 26);
    },
    async exportCsv(filters) {
      if (role === "supervisor") deny("Executive access required.");
      const span = dateSpanDays(filters.dateFrom, filters.dateTo);
      if (span < 1 || span > 93) deny("Choose a date range up to 93 days.");
      const vehicleFilter = filters.vehicle?.trim().toUpperCase() || "";
      const status = filters.status ?? "all";
      const matched = records
        .filter(
          (r) =>
            r.state === "submitted" &&
            r.date >= filters.dateFrom &&
            r.date <= filters.dateTo &&
            inScope(r.siteId, filters.siteId) &&
            (!vehicleFilter || r.registration === vehicleFilter) &&
            (status === "with_defects"
              ? r.defects.length > 0
              : status === "no_defects"
                ? r.defects.length === 0
                : true),
        )
        .sort((a, b) => b.submittedAt!.localeCompare(a.submittedAt!) || a.id.localeCompare(b.id));
      const bounded = matched.slice(0, 1000);
      const rows = bounded.map((r) => ({
        reference: r.reference ?? "",
        inspectionDate: r.date,
        submittedAt: r.submittedAt ?? "",
        registration: r.registration,
        site: r.site,
        supervisor: r.supervisor,
        driver: r.driver ?? "",
        mileageKm: r.mileageKm,
        template: "demo-road v" + r.template.version,
        status: r.defects.length ? "Defects recorded" : "No defects recorded",
        defectCount: r.defects.length,
        openDefectCount: r.defects.filter((d) => d.state === "open" || d.state === "under_review")
          .length,
        correctionCount: r.corrections.length,
        syncStatus: media.status.get(r.id) ?? "pending",
        attested: r.attested,
        additionalRemarks: r.additionalRemarks ?? "",
      }));
      const csv = buildReportCsv(rows);
      const dayKeys = new Set(
        store.scheduleDays
          .filter(
            (sd) =>
              sd.scheduleDate >= filters.dateFrom &&
              sd.scheduleDate <= filters.dateTo &&
              inScope(sd.siteId, filters.siteId) &&
              sd.dayType === "operating",
          )
          .map((sd) => sd.scheduleDate + ":" + sd.siteId),
      );
      const expected = store.snapshots.filter(
        (s) =>
          s.expected &&
          dayKeys.has(s.scheduleDate + ":" + s.siteId) &&
          (!vehicleFilter || s.registration === vehicleFilter),
      );
      const completed = expected.filter((s) =>
        matched.some((r) => r.date === s.scheduleDate && r.vehicleId === s.vehicleId),
      ).length;
      pushAudit("report.export", "report", filters.siteId ?? null, {
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        status,
        rowCount: rows.length,
        truncated: matched.length > 1000,
      });
      return {
        csv,
        filename: `seascape-demo-${filters.dateFrom}-to-${filters.dateTo}.csv`,
        rowCount: rows.length,
        truncated: matched.length > 1000,
        scheduleConfigured: store.scheduleDays.some(
          (sd) =>
            sd.scheduleDate >= filters.dateFrom &&
            sd.scheduleDate <= filters.dateTo &&
            inScope(sd.siteId, filters.siteId),
        ),
        expected: expected.length,
        completed,
        missing: Math.max(0, expected.length - completed),
      };
    },
    async health() {
      if (role !== "senior" && role !== "admin") deny("Senior or administrator access required.");
      const allPhotos = records.flatMap((r) => filesFor(media, r.id));
      const photoBytes = allPhotos.reduce((sum, p) => sum + p.bytes, 0);
      const dbBytes = 4_200_000;
      const done = records.filter(
        (r) => r.state === "submitted" && (media.status.get(r.id) ?? "pending") === "synced",
      ).length;
      const pending = records.filter(
        (r) => r.state === "submitted" && (media.status.get(r.id) ?? "pending") === "pending",
      ).length;
      const deadJobs = store.jobs.filter((j) => j.state === "dead");
      const retryJobs = store.jobs.filter((j) => j.state === "retry");
      const errorCounts = new Map<string, { count: number; latestAt: string }>();
      for (const j of [...deadJobs, ...retryJobs]) {
        if (!j.lastError) continue;
        const prev = errorCounts.get(j.lastError);
        errorCounts.set(j.lastError, {
          count: (prev?.count ?? 0) + 1,
          latestAt: prev && prev.latestAt > j.createdAt ? prev.latestAt : j.createdAt,
        });
      }
      return {
        mode: "mock",
        demoEnabled: true,
        canRetry: role === "admin",
        checkedAt: new Date().toISOString(),
        queue: {
          pending,
          processing: 0,
          retry: retryJobs.length,
          done,
          dead: deadJobs.length,
          oldestDueAt: null,
          lagSeconds: 0,
          maxAttempts: Math.max(0, ...store.jobs.map((j) => j.attempts)),
          lastCompletedAt: done ? new Date().toISOString() : null,
          lastReconciledAt: done ? new Date().toISOString() : null,
        },
        storage: {
          readyPhotos: allPhotos.length,
          reservedPhotos: 0,
          failedPhotos: 0,
          removedPhotos: media.removed.size,
          photoBytes,
          orphanReviewPending: 0,
          dbBytes,
          dbQuotaBytes: 500_000_000,
          driveQuotaBytes: 15_000_000_000,
          dbAlert: storageAlertLevel(dbBytes, 500_000_000),
          driveAlert: storageAlertLevel(photoBytes, 15_000_000_000),
        },
        errorSummary: [...errorCounts.entries()].map(([code, v]) => ({ code, ...v })),
        jobs: role === "admin" ? [...deadJobs, ...retryJobs].map((j) => ({ ...j })) : [],
        workbooks:
          role === "admin"
            ? [
                {
                  period: colomboDay(new Date()).slice(0, 4),
                  configured: true,
                  createdAt: new Date().toISOString(),
                },
              ]
            : [],
      };
    },
    async requeue(jobId) {
      if (role !== "admin") deny("Administrator access required.");
      const job = store.jobs.find((j) => j.id === jobId);
      if (!job || job.state === "done") deny("Job cannot be requeued.");
      const priorState = job.state;
      job.state = "retry";
      job.attempts = 0;
      job.nextAttemptAt = new Date().toISOString();
      pushAudit("mirror.requeue", "sync_job", jobId, {
        priorState,
        priorError: job.lastError,
      });
    },
    async audit(filters) {
      if (role !== "admin") deny("Administrator access required.");
      const entries = store.audit.filter((entry) => {
        const day = colomboDay(new Date(entry.createdAt));
        if (filters.dateFrom && day < filters.dateFrom) return false;
        if (filters.dateTo && day > filters.dateTo) return false;
        if (filters.action && !entry.action.startsWith(filters.action)) return false;
        if (filters.entityType && entry.entityType !== filters.entityType) return false;
        return true;
      });
      const slice = entries.slice(filters.page * 25, filters.page * 25 + 26);
      return {
        entries: slice.slice(0, 25).map((e) => ({
          ...e,
          metadata: sanitizeDemoMetadata(e.metadata),
        })),
        hasNext: slice.length > 25,
        page: filters.page,
      };
    },
    async vehiclesForSite(siteId) {
      const today = colomboDay(new Date());
      return data.vehicles
        .filter(
          (v) => v.site_id === siteId && v.category === "road" && effective(v, today) === "Active",
        )
        .map((v) => ({
          id: v.id,
          registration: v.registration ?? v.serial_no ?? v.fleet_code ?? "Vehicle",
        }));
    },
  };
}
