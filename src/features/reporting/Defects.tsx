import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { message, nextState, stateNames, timestamp, type Inspections } from "../inspections/model";
import type { DefectFilters, DefectRow, Reporting } from "./api";

function DefectReview({
  api,
  defect,
  onUpdated,
}: {
  api: Inspections;
  defect: DefectRow;
  onUpdated: () => void;
}) {
  const target = nextState[defect.state];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  if (!target || api.role === "supervisor") return null;

  return (
    <form
      className="append"
      onChange={() => setKey(crypto.randomUUID())}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const note = String(new FormData(e.currentTarget).get("note") ?? "").trim();
        if (!note) {
          setError("Enter a follow-up note.");
          return;
        }
        setBusy(true);
        setError("");
        try {
          await api.review({
            defectId: defect.id,
            newState: target,
            note,
            idempotencyKey: key,
          });
          onUpdated();
        } catch (err) {
          setError(message(err));
          setBusy(false);
        }
      }}
    >
      <label>
        Review note
        <input
          name="note"
          maxLength={2000}
          required
          disabled={busy}
          placeholder="Action taken or finding"
        />
      </label>
      {error && (
        <p role="alert" className="problem">
          {error}
        </p>
      )}
      <button className="secondary" type="submit" disabled={busy}>
        {busy ? "Saving…" : "Move to " + stateNames[target]}
      </button>
    </form>
  );
}

export function DefectsView({
  reporting,
  inspections,
}: {
  reporting: Reporting;
  inspections: Inspections;
}) {
  const [filters, setFilters] = useState<DefectFilters>({ page: 0 });
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ["defects-list", reporting.role, reporting.demo, filters],
    queryFn: () => reporting.defects(filters),
    retry: false,
    gcTime: 0,
  });
  const sitesQuery = useQuery({
    queryKey: ["defect-sites", reporting.role, reporting.demo],
    queryFn: () =>
      reporting.overview({
        dateFrom: "2020-01-01",
        dateTo: "2020-01-01",
        status: "all",
      }),
    retry: false,
    gcTime: 0,
  });
  const detailBase = reporting.role === "admin" ? "/admin/inspections/" : "/executive/inspections/";
  const rows = query.data ?? [];

  return (
    <section className="reporting-page" aria-labelledby="page-title">
      <div className="heading-row">
        <div>
          <h1 id="page-title">Defects</h1>
          <p className="subtitle">
            <ShieldAlert size={16} aria-hidden />
            Defect tracking only · Company staff determine vehicle fitness.
          </p>
        </div>
      </div>

      <form
        className="paper report-filters"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const rawState = String(form.get("state") || "");
          setFilters({
            state: rawState ? (rawState as DefectFilters["state"]) : undefined,
            siteId: String(form.get("siteId") || "") || undefined,
            vehicle:
              String(form.get("vehicle") || "")
                .trim()
                .toUpperCase() || undefined,
            page: 0,
          });
        }}
      >
        <label>
          State
          <select name="state" defaultValue={filters.state ?? ""}>
            <option value="">All states</option>
            <option value="open">Open</option>
            <option value="under_review">Under review</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <label>
          Site
          <select name="siteId" defaultValue={filters.siteId ?? ""}>
            <option value="">All accessible sites</option>
            {sitesQuery.data?.sites.map((s) => (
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
        <output>Loading defects…</output>
      ) : !rows.length ? (
        <p className="intro">No defects match these filters.</p>
      ) : (
        <>
          <div className="defect-list">
            {rows.slice(0, 25).map((defect) => (
              <article className="paper defect-card" key={defect.id}>
                <div className="defect-head">
                  <div>
                    <h2>{defect.item.label}</h2>
                    <small>
                      {defect.inspection.registration} · {defect.inspection.site} ·{" "}
                      {defect.inspection.date} · {defect.item.section}
                    </small>
                  </div>
                  <span className={"status defect-" + defect.state}>
                    {stateNames[defect.state]}
                  </span>
                </div>
                <p>{defect.response?.remarks || "No remark recorded."}</p>
                <p className="defect-meta">
                  <Link className="minor-link" to={detailBase + defect.inspection.id}>
                    {defect.inspection.reference ?? "View inspection"}
                  </Link>{" "}
                  · Reported by {defect.inspection.supervisor}
                </p>
                {defect.events.length > 0 && (
                  <div className="defect-history">
                    {defect.events.map((ev, idx) => (
                      <div className="event" key={idx}>
                        <strong>{stateNames[ev.state]}</strong>
                        <p>{ev.note}</p>
                        <small>
                          {timestamp(ev.at)} · Staff {ev.actor.slice(0, 8)}
                        </small>
                      </div>
                    ))}
                  </div>
                )}
                <DefectReview
                  api={inspections}
                  defect={defect}
                  onUpdated={() => {
                    void cache.invalidateQueries({ queryKey: ["defects-list"] });
                    void cache.invalidateQueries({ queryKey: ["executive-overview"] });
                  }}
                />
              </article>
            ))}
          </div>
          {(filters.page > 0 || rows.length > 25) && (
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
                disabled={rows.length <= 25}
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
