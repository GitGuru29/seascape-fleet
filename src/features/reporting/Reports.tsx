import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer } from "lucide-react";
import { colomboDay } from "../../lib/dates";
import { message } from "../inspections/model";
import {
  triggerCsvDownload,
  type CsvExportResult,
  type OverviewFilters,
  type Reporting,
  type ReportStatus,
} from "./api";

function defaultRange(): { dateFrom: string; dateTo: string } {
  const today = colomboDay(new Date());
  const start = new Date(today + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - 6);
  return { dateFrom: start.toISOString().slice(0, 10), dateTo: today };
}

export function ReportsView({ reporting }: { reporting: Reporting }) {
  const [defaults] = useState(defaultRange);
  const [filters, setFilters] = useState<OverviewFilters>({
    dateFrom: defaults.dateFrom,
    dateTo: defaults.dateTo,
    status: "all",
  });
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<CsvExportResult | null>(null);
  const [exportError, setExportError] = useState("");

  const query = useQuery({
    queryKey: ["reports-overview", reporting.role, reporting.demo, filters],
    queryFn: () => reporting.overview(filters),
    retry: false,
    gcTime: 0,
  });
  const data = query.data;

  async function runExport() {
    if (exporting) return;
    setExporting(true);
    setExportError("");
    setExportResult(null);
    try {
      const result = await reporting.exportCsv(filters);
      triggerCsvDownload(result.csv, result.filename);
      setExportResult(result);
    } catch (err) {
      setExportError(message(err));
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="reporting-page" aria-labelledby="page-title">
      <div className="heading-row">
        <div>
          <h1 id="page-title">Reports</h1>
          <p className="subtitle">
            {reporting.demo
              ? "Synthetic report data · Exports are formula-safe CSV files."
              : "Scoped report summaries · Exports are logged in the audit trail."}
          </p>
        </div>
        <div className="quick-links print-hide">
          <button className="primary" type="button" disabled={exporting} onClick={runExport}>
            <Download size={16} aria-hidden />
            {exporting ? "Preparing…" : "Export CSV"}
          </button>
          <button className="secondary" type="button" onClick={() => window.print()}>
            <Printer size={16} aria-hidden /> Print
          </button>
        </div>
      </div>

      <form
        className="paper report-filters print-hide"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          setExportResult(null);
          setExportError("");
          setFilters({
            dateFrom: String(form.get("dateFrom") || defaults.dateFrom),
            dateTo: String(form.get("dateTo") || defaults.dateTo),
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
          From
          <input name="dateFrom" type="date" defaultValue={filters.dateFrom} required />
        </label>
        <label>
          To
          <input name="dateTo" type="date" defaultValue={filters.dateTo} required />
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

      {exportError && (
        <p role="alert" className="problem">
          {exportError}
        </p>
      )}
      {exportResult && (
        <output className="saved">
          Exported {exportResult.rowCount} rows to {exportResult.filename}.
          {exportResult.truncated
            ? " Result capped at 1,000 rows — narrow your date range to export all records."
            : ""}
        </output>
      )}

      {query.isError ? (
        <div role="alert" className="problem">
          {message(query.error)}{" "}
          <button type="button" onClick={() => query.refetch()}>
            Retry
          </button>
        </div>
      ) : !data ? (
        <output>Loading report…</output>
      ) : (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <span>Range</span>
              <strong className="kpi-text">
                {data.dateFrom} – {data.dateTo}
              </strong>
              <small>Asia/Colombo calendar dates (max 93 days)</small>
            </div>
            <div className="kpi-card">
              <span>Expected</span>
              <strong>{data.scheduleConfigured ? data.expected : "Not configured"}</strong>
              <small>
                {data.scheduleConfigured
                  ? `${data.exempt} exempt · ${data.configuredSiteDays}/${data.totalSiteDays} site-days`
                  : "Schedule snapshots missing"}
              </small>
            </div>
            <div className="kpi-card">
              <span>Completed / Missing</span>
              <strong>
                {data.scheduleConfigured ? `${data.completed} / ${data.missing}` : "—"}
              </strong>
              <small>Strictly matched to scheduled vehicles</small>
            </div>
            <div className="kpi-card">
              <span>Submitted</span>
              <strong>{data.submitted}</strong>
              <small>{data.defects.total} defects recorded in range</small>
            </div>
          </div>

          <section className="paper">
            <h2>Daily breakdown</h2>
            <p className="intro">
              Formula characters are escaped in CSV exports. Submitted counts do not certify vehicle
              fitness.
            </p>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Schedule</th>
                    <th>Expected</th>
                    <th>Exempt</th>
                    <th>Completed</th>
                    <th>Missing</th>
                    <th>Submitted</th>
                    <th>Defects</th>
                  </tr>
                </thead>
                <tbody>
                  {data.daily.map((day) => (
                    <tr key={day.date}>
                      <td>{day.date}</td>
                      <td>{day.scheduleConfigured ? day.dayTypes.join(", ") : "Not configured"}</td>
                      <td>{day.scheduleConfigured ? day.expected : "—"}</td>
                      <td>{day.scheduleConfigured ? day.exempt : "—"}</td>
                      <td>{day.scheduleConfigured ? day.completed : "—"}</td>
                      <td>{day.scheduleConfigured ? day.missing : "—"}</td>
                      <td>{day.submitted}</td>
                      <td>{day.defectsRecorded}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </section>
  );
}
