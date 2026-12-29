import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  FileSpreadsheet,
  ShieldAlert,
} from "lucide-react";
import { Link } from "react-router-dom";
import { colomboDay, dayLabel } from "../../lib/dates";
import { VehicleArt } from "../fleet/VehicleArt";
import type { Vehicle } from "../fleet/demo";
import { message } from "../inspections/model";
import { type OverviewFilters, type Reporting, type ReportStatus } from "./api";

const dayTypeNames = {
  operating: "Operating",
  weekend: "Weekend",
  holiday: "Holiday",
  exempt: "Exempt",
} as const;

function ScheduleCapturePanel({
  reporting,
  sites,
  today,
  existing,
  onSaved,
}: {
  reporting: Reporting;
  sites: { id: string; name: string; active: boolean }[];
  today: string;
  existing: {
    siteId: string;
    scheduleDate: string;
    version: number;
    dayType: string;
    note: string | null;
  }[];
  onSaved: () => void;
}) {
  const activeSites = sites.filter((s) => s.active);
  const [siteId, setSiteId] = useState(activeSites[0]?.id ?? "");
  const [dayType, setDayType] = useState<"operating" | "weekend" | "holiday" | "exempt">(
    "operating",
  );
  const [note, setNote] = useState("");
  const [exemptIds, setExemptIds] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const vehiclesQuery = useQuery({
    queryKey: ["schedule-vehicles", reporting.demo, siteId],
    queryFn: () => reporting.vehiclesForSite(siteId),
    enabled: !!siteId && dayType === "operating",
    retry: false,
    gcTime: 0,
  });

  if (!activeSites.length) return null;
  const current = existing.find((d) => d.siteId === siteId && d.scheduleDate === today);

  return (
    <details className="schedule-panel">
      <summary>
        {current
          ? `Update today's schedule snapshot (v${current.version})`
          : "Capture today's schedule snapshot (provisional)"}
      </summary>
      <form
        className="schedule-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const exemptions =
            dayType === "operating"
              ? Object.entries(exemptIds)
                  .filter(([, reason]) => reason.trim().length > 0)
                  .map(([vehicleId, reason]) => ({ vehicleId, reason: reason.trim() }))
              : [];
          if (dayType !== "operating" && !note.trim()) {
            setError("Provide a reason for non-operating days.");
            return;
          }
          setBusy(true);
          setError("");
          setNotice("");
          try {
            const result = await reporting.captureSchedule({
              scheduleDate: today,
              siteId,
              dayType,
              note: note.trim() || null,
              expectedVersion: current?.version ?? null,
              exemptions,
              idempotencyKey: crypto.randomUUID(),
            });
            setNotice(`Schedule saved for ${today} (v${result.version}).`);
            setExemptIds({});
            onSaved();
          } catch (err) {
            setError(message(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="intro">
          Provisional A02 rule · Snapshots lock the expected road vehicles for {today}{" "}
          (Asia/Colombo). Past dates remain immutable after midnight.
        </p>
        <div className="report-filters">
          <label>
            Site
            <select
              name="scheduleSiteId"
              value={siteId}
              onChange={(e) => {
                setSiteId(e.target.value);
                setExemptIds({});
              }}
            >
              {activeSites.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Day type
            <select
              name="scheduleDayType"
              value={dayType}
              onChange={(e) =>
                setDayType(e.target.value as "operating" | "weekend" | "holiday" | "exempt")
              }
            >
              <option value="operating">Operating day</option>
              <option value="weekend">Weekend</option>
              <option value="holiday">Holiday</option>
              <option value="exempt">Exempt day</option>
            </select>
          </label>
          <label>
            {dayType === "operating" ? "Note (optional)" : "Reason (required)"}
            <input
              name="scheduleNote"
              type="text"
              maxLength={500}
              required={dayType !== "operating"}
              value={note}
              placeholder={dayType === "operating" ? "Optional note" : "e.g. Public holiday"}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        </div>
        {dayType === "operating" && vehiclesQuery.data && vehiclesQuery.data.length > 0 && (
          <fieldset className="exemption-list">
            <legend>Optional vehicle exemptions (enter a reason to exempt)</legend>
            {vehiclesQuery.data.map((v) => (
              <label key={v.id}>
                <span>{v.registration}</span>
                <input
                  name={"exempt-" + v.id}
                  type="text"
                  maxLength={500}
                  placeholder="Expected (leave blank) or reason to exempt"
                  value={exemptIds[v.id] ?? ""}
                  onChange={(e) => {
                    const value = e.target.value;
                    setExemptIds((prev) => {
                      const next = { ...prev };
                      if (value) next[v.id] = value;
                      else delete next[v.id];
                      return next;
                    });
                  }}
                />
              </label>
            ))}
          </fieldset>
        )}
        {error && (
          <p role="alert" className="problem">
            {error}
          </p>
        )}
        {notice && (
          <output className="saved">
            <Check size={16} aria-hidden /> {notice}
          </output>
        )}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save schedule snapshot"}
        </button>
      </form>
    </details>
  );
}

export function ExecutiveOverview({
  reporting,
  submitted,
}: {
  reporting: Reporting;
  submitted?: readonly Vehicle[];
}) {
  const [today] = useState(() => colomboDay(new Date()));
  const [todayLabel] = useState(() => dayLabel(new Date()));
  const [filters, setFilters] = useState<OverviewFilters>({
    dateFrom: today,
    dateTo: today,
    status: "all",
  });
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ["executive-overview", reporting.role, reporting.demo, filters],
    queryFn: () => reporting.overview(filters),
    retry: false,
    gcTime: 0,
  });
  const data = query.data;
  const healthPath =
    reporting.role === "admin"
      ? "/admin/integrations"
      : reporting.role === "senior"
        ? "/executive/integrations"
        : null;
  const canCapture = reporting.role === "admin" || reporting.role === "senior";
  const detailBase = reporting.role === "admin" ? "/admin/inspections/" : "/executive/inspections/";

  return (
    <section className="reporting-page" aria-labelledby="page-title">
      <div className="heading-row">
        <div>
          <h1 id="page-title">Fleet overview</h1>
          <p className="subtitle">
            <CalendarDays size={16} aria-hidden />
            {todayLabel}
          </p>
        </div>
        <div className="quick-links">
          <Link className="secondary" to="/executive/reports">
            <FileSpreadsheet size={16} aria-hidden /> Reports &amp; CSV
          </Link>
          <Link className="secondary" to="/executive/defects">
            <ShieldAlert size={16} aria-hidden /> Defects
          </Link>
        </div>
      </div>

      <form
        className="paper report-filters"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const date = String(form.get("date") || today);
          setFilters({
            dateFrom: date,
            dateTo: date,
            siteId: String(form.get("siteId") || "") || undefined,
            vehicle:
              String(form.get("vehicle") || "")
                .trim()
                .toUpperCase() || undefined,
            status: (String(form.get("status") || "all") as ReportStatus) || "all",
          });
        }}
      >
        <label>
          Date
          <input name="date" type="date" defaultValue={filters.dateFrom} />
        </label>
        <label>
          Site
          <select name="siteId" defaultValue={filters.siteId ?? ""}>
            <option value="">All accessible sites</option>
            {data?.sites.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Vehicle
          <input
            name="vehicle"
            maxLength={32}
            placeholder="Exact registration"
            defaultValue={filters.vehicle ?? ""}
          />
        </label>
        <label>
          Status
          <select name="status" defaultValue={filters.status ?? "all"}>
            <option value="all">All submitted</option>
            <option value="with_defects">With defects</option>
            <option value="no_defects">No defects</option>
          </select>
        </label>
        <button className="secondary" type="submit">
          Apply
        </button>
      </form>

      {query.isError && (
        <div role="alert" className="problem">
          {message(query.error)}{" "}
          <button type="button" onClick={() => query.refetch()}>
            Retry
          </button>
        </div>
      )}

      {data && (
        <>
          <div className="kpi-grid" aria-label="Daily summary">
            <div className="kpi-card">
              <span>Expected</span>
              <strong>{data.scheduleConfigured ? data.expected : "Not configured"}</strong>
              <small>
                {data.scheduleConfigured
                  ? `${data.dateFrom}${data.exempt ? ` · ${data.exempt} exempt` : ""}`
                  : `${data.configuredSiteDays} of ${data.totalSiteDays} site-days set`}
              </small>
            </div>
            <div className="kpi-card">
              <span>Submitted</span>
              <strong>{data.submitted}</strong>
              <small>
                {data.scheduleConfigured
                  ? `${data.completed} of ${data.expected} scheduled completed`
                  : "Submitted records only"}
              </small>
            </div>
            <div className="kpi-card">
              <span>Missing</span>
              <strong className={data.scheduleConfigured && data.missing > 0 ? "negative" : ""}>
                {data.scheduleConfigured ? data.missing : "—"}
              </strong>
              <small>
                {data.scheduleConfigured ? "Scheduled vehicles pending" : "No schedule denominator"}
              </small>
            </div>
            <div className="kpi-card">
              <span>Open defects</span>
              <strong className={data.defects.openBacklog > 0 ? "negative" : ""}>
                {data.defects.openBacklog}
              </strong>
              <small>{data.defects.total} recorded on selected date</small>
            </div>
            <div className="kpi-card">
              <span>Register sync</span>
              <strong className={data.sync.attention > 0 ? "negative" : ""}>
                {data.sync.attention > 0
                  ? `${data.sync.attention} attention`
                  : data.sync.pending > 0
                    ? `${data.sync.pending} pending`
                    : "Synced"}
              </strong>
              <small>
                {healthPath ? (
                  <Link className="minor-link" to={healthPath}>
                    View sync health
                  </Link>
                ) : (
                  `${data.sync.synced} mirrored`
                )}
              </small>
            </div>
          </div>

          {!data.scheduleConfigured ? (
            <p className="notice">
              No operating schedule is configured for this range. Showing submitted inspections only
              — compliance ratios are not estimated.
            </p>
          ) : data.scheduleDays.length > 0 ? (
            <p className="notice">
              Schedule snapshots:{" "}
              {data.scheduleDays
                .map(
                  (sd) =>
                    `${sd.siteName} (${dayTypeNames[sd.dayType]}${sd.note ? `: ${sd.note}` : ""})`,
                )
                .join(" · ")}
              . Submitted inspections do not certify vehicle fitness.
            </p>
          ) : null}

          {canCapture && (
            <ScheduleCapturePanel
              reporting={reporting}
              sites={data.sites}
              today={data.today}
              existing={data.scheduleDays}
              onSaved={() => void cache.invalidateQueries({ queryKey: ["executive-overview"] })}
            />
          )}

          {data.scheduleConfigured && data.missingVehicles.length > 0 && (
            <section className="paper" aria-labelledby="missing-heading">
              <h2 id="missing-heading" className="section-heading">
                <AlertTriangle size={18} aria-hidden /> Uninspected expected vehicles
              </h2>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Vehicle</th>
                      <th>Site</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.missingVehicles.map((m) => (
                      <tr key={m.scheduleDate + ":" + m.vehicleId}>
                        <td>{m.scheduleDate}</td>
                        <td>
                          <strong>{m.registration}</strong>
                        </td>
                        <td>{m.siteName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {submitted && (
        <>
          <h2 className="subhead">Submitted sample records</h2>
          <p className="intro">
            Submitted sample records only. Select a vehicle to open its read-only snapshot.
          </p>
          <div className="vehicle-grid">
            {submitted.map((v) => (
              <Link
                key={v.inspectionId ?? v.id}
                className="vehicle"
                to={detailBase + (v.inspectionId ?? "")}
              >
                <div className="vehicle-scene">
                  <span className="status submitted">
                    <Check aria-hidden size={14} />
                    {v.status}
                  </span>
                  <VehicleArt vehicle={v} />
                </div>
                <div className="vehicle-label">
                  <div>
                    <strong>{v.id}</strong>
                    <span>{v.site ?? v.name}</span>
                  </div>
                  <span className="arrow">
                    <ChevronRight size={19} aria-hidden />
                  </span>
                </div>
              </Link>
            ))}
          </div>
          {!submitted.length && (
            <div className="empty">
              <Clock3 aria-hidden />
              <h2>No submitted records yet</h2>
            </div>
          )}
        </>
      )}
    </section>
  );
}
