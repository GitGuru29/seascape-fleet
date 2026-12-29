import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ScrollText } from "lucide-react";
import { message, timestamp } from "../inspections/model";
import type { AuditFilters, Reporting } from "./api";

const actionGroups = [
  ["", "All actions"],
  ["account.", "Accounts"],
  ["password.", "Passwords"],
  ["fleet.", "Fleet & assignments"],
  ["inspection.", "Inspections & corrections"],
  ["defect.", "Defect reviews"],
  ["template.", "Templates"],
  ["photo.", "Evidence photos"],
  ["schedule.", "Schedules"],
  ["report.", "Report exports"],
  ["mirror.", "Register sync"],
] as const;

const entityTypes = [
  "",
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
] as const;

function MetadataToggle({ action, metadata }: { action: string; metadata: unknown }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="meta-details">
      <button
        type="button"
        className="minor"
        aria-expanded={open}
        aria-label={"Metadata for " + action}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Hide" : "View"}
      </button>
      {open && <pre>{JSON.stringify(metadata, null, 2)}</pre>}
    </div>
  );
}

export function AuditView({ reporting }: { reporting: Reporting }) {
  const [filters, setFilters] = useState<AuditFilters>({ page: 0 });
  const query = useQuery({
    queryKey: ["audit-log", reporting.role, reporting.demo, filters],
    queryFn: () => reporting.audit(filters),
    retry: false,
    gcTime: 0,
  });

  return (
    <section className="reporting-page" aria-labelledby="page-title">
      <div className="heading-row">
        <div>
          <h1 id="page-title">Audit log</h1>
          <p className="subtitle">
            <ScrollText size={16} aria-hidden />
            Append-only activity trail · Secrets, emails and tokens are excluded.
          </p>
        </div>
      </div>

      <form
        className="paper report-filters"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          setFilters({
            dateFrom: String(form.get("dateFrom") || "") || undefined,
            dateTo: String(form.get("dateTo") || "") || undefined,
            action: String(form.get("action") || "") || undefined,
            entityType: String(form.get("entityType") || "") || undefined,
            page: 0,
          });
        }}
      >
        <label>
          From
          <input name="dateFrom" type="date" defaultValue={filters.dateFrom ?? ""} />
        </label>
        <label>
          To
          <input name="dateTo" type="date" defaultValue={filters.dateTo ?? ""} />
        </label>
        <label>
          Action
          <select name="action" defaultValue={filters.action ?? ""}>
            {actionGroups.map(([val, label]) => (
              <option value={val} key={label}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Entity
          <select name="entityType" defaultValue={filters.entityType ?? ""}>
            {entityTypes.map((type) => (
              <option value={type} key={type || "all"}>
                {type || "All entities"}
              </option>
            ))}
          </select>
        </label>
        <button className="secondary" type="submit">
          Filter
        </button>
        <button
          className="minor"
          type="button"
          onClick={(e) => {
            e.currentTarget.form?.reset();
            setFilters({ page: 0 });
          }}
        >
          Clear
        </button>
      </form>

      {query.isError ? (
        <div role="alert" className="problem">
          {message(query.error)}{" "}
          <button type="button" onClick={() => query.refetch()}>
            Retry
          </button>
        </div>
      ) : !query.data ? (
        <output>Loading audit trail…</output>
      ) : !query.data.entries.length ? (
        <p className="intro">No audit entries match these filters.</p>
      ) : (
        <>
          <div className="paper">
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Time (Colombo)</th>
                    <th>Action</th>
                    <th>Actor</th>
                    <th>Entity</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.entries.map((entry) => (
                    <tr key={String(entry.id)}>
                      <td>{timestamp(entry.createdAt)}</td>
                      <td>
                        <code>{entry.action}</code>
                      </td>
                      <td>
                        {entry.actorName}
                        {entry.actorRole ? (
                          <small className="cell-sub">{entry.actorRole}</small>
                        ) : null}
                      </td>
                      <td>
                        {entry.entityType}
                        {entry.entityId ? (
                          <small className="cell-sub">{entry.entityId.slice(0, 8)}</small>
                        ) : null}
                      </td>
                      <td>
                        <MetadataToggle action={entry.action} metadata={entry.metadata} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {(filters.page > 0 || query.data.hasNext) && (
            <div className="pager">
              <button
                aria-label="Previous page"
                disabled={filters.page === 0}
                onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
              >
                <ChevronLeft />
              </button>
              Page {filters.page + 1}
              <button
                aria-label="Next page"
                disabled={!query.data.hasNext}
                onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
