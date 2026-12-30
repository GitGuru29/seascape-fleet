import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { colomboDay } from "../../lib/dates";
import { triggerCsvDownload, type Reporting } from "../reporting/api";
import { message, type Entry, type Filters, type Inspections, type Line } from "./model";
import { Editor } from "./Editor";
import { Detail } from "./Detail";
function Pager({ page, next, go }: { page: number; next: boolean; go: (p: number) => void }) {
  if (!page && !next) return null;
  return (
    <div className="pager">
      <button aria-label="Previous page" disabled={!page} onClick={() => go(page - 1)}>
        <ChevronLeft />
      </button>
      Page {page + 1}
      <button aria-label="Next page" disabled={!next} onClick={() => go(page + 1)}>
        <ChevronRight />
      </button>
    </div>
  );
}
function Retry({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="problem">
      {message(error)} <button onClick={retry}>Retry</button>
    </div>
  );
}
export function InspectionPage({ api }: { api: Inspections }) {
  const [today] = useState(() => colomboDay(new Date()));
  const id = useParams().id!;
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((n) => n + 1);
  const result = useQuery({
    queryKey: ["inspection", api.role, id, revision],
    queryFn: () => api.detail(id),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (result.isError) return <Retry error={result.error} retry={reload} />;
  if (!result.data) return <output>Loading inspection…</output>;
  const i = result.data;
  if (i.state === "submitted")
    return <Detail key={id + revision} api={api} record={i} reload={reload} />;
  if (api.role !== "supervisor") return <p role="alert">Draft unavailable.</p>;
  if (api.demo && i.date !== today)
    return (
      <p role="alert">
        This draft is from a previous day.{" "}
        <Link className="minor" to="/supervisor">
          Return to today
        </Link>
      </p>
    );
  return <Editor key={id + revision} api={api} record={i} reload={reload} />;
}
export function InspectionHistory({
  api,
  sample,
  reporting,
}: {
  api: Inspections;
  sample?: (filters: Filters) => Line[];
  reporting?: Reporting | undefined;
}) {
  const [filters, set] = useState<Filters>({ date: "", vehicle: "", page: 0 });
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState("");
  const [exportError, setExportError] = useState("");
  const rows = useQuery({
    queryKey: ["history", api.role, filters],
    queryFn: () => api.history(filters),
    enabled: !sample,
    retry: false,
    gcTime: 0,
  });
  const list = sample ? sample(filters) : rows.data;
  const path =
    "/" +
    (api.role === "admin" ? "admin" : api.role === "supervisor" ? "supervisor" : "executive") +
    "/inspections/";
  async function downloadFiltered() {
    if (!reporting || exporting) return;
    setExporting(true);
    setExportError("");
    setExportNote("");
    try {
      const today = colomboDay(new Date());
      const start = new Date(today + "T00:00:00Z");
      start.setUTCDate(start.getUTCDate() - 6);
      const dateFrom = filters.date || start.toISOString().slice(0, 10);
      const dateTo = filters.date || today;
      const result = await reporting.exportCsv({
        dateFrom,
        dateTo,
        vehicle: filters.vehicle || undefined,
        status: "all",
      });
      triggerCsvDownload(result.csv, result.filename);
      setExportNote(
        `Exported ${result.rowCount} rows (${dateFrom} to ${dateTo}).${
          result.truncated ? " Capped at 1,000 rows." : ""
        }`,
      );
    } catch (err) {
      setExportError(message(err));
    } finally {
      setExporting(false);
    }
  }
  return (
    <section className="inspection">
      <div className="heading-row">
        <div>
          <h1>{api.role === "supervisor" ? "Inspection history" : "Submitted inspections"}</h1>
          <p className="intro">
            {api.demo
              ? "Sample records · Changes reset on reload"
              : "Submitted records in your scope"}
          </p>
        </div>
        {reporting && api.role !== "supervisor" && (
          <button
            className="secondary"
            type="button"
            disabled={exporting}
            onClick={downloadFiltered}
          >
            <Download size={16} aria-hidden />
            {exporting ? "Exporting…" : "Export CSV"}
          </button>
        )}
      </div>
      {exportError && (
        <p role="alert" className="problem">
          {exportError}
        </p>
      )}
      {exportNote && <output className="saved">{exportNote}</output>}
      <form
        className="paper search-history"
        key={filters.date + filters.vehicle}
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          set({
            date: String(form.get("date")),
            vehicle: String(form.get("vehicle")).trim(),
            page: 0,
          });
        }}
      >
        <label>
          Date
          <input name="date" type="date" defaultValue={filters.date} />
        </label>
        <label>
          Vehicle
          <input
            name="vehicle"
            maxLength={32}
            placeholder="Exact registration"
            defaultValue={filters.vehicle}
          />
        </label>
        <button className="secondary">Filter</button>
        <button
          className="minor"
          type="button"
          onClick={(e) => {
            e.currentTarget.form?.reset();
            set({ date: "", vehicle: "", page: 0 });
          }}
        >
          Clear
        </button>
      </form>
      {rows.isError ? (
        <Retry error={rows.error} retry={() => rows.refetch()} />
      ) : !list ? (
        <output>Loading inspections…</output>
      ) : !list.length ? (
        <p className="intro">No submissions match these filters.</p>
      ) : (
        <>
          <div className="paper history">
            {list.slice(0, 25).map((i) => (
              <Link to={path + i.id} key={i.id}>
                <span>
                  <strong>{i.registration}</strong>
                  <small>
                    {i.date} · {i.site} · {i.supervisor}
                  </small>
                </span>
                <span>{i.reference}</span>
                <ChevronRight size={17} />
              </Link>
            ))}
          </div>
          <Pager
            page={filters.page}
            next={list.length > 25}
            go={(page) => set({ ...filters, page })}
          />
        </>
      )}
    </section>
  );
}
function Start({ api, row }: { api: Inspections; row: Entry }) {
  const [today] = useState(() => colomboDay(new Date()));
  const navigate = useNavigate();
  const [clientId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  async function start() {
    if (busy) return;
    setBusy(true);
    try {
      const id = await api.create(row.id, clientId);
      navigate("/supervisor/inspections/" + id, { replace: true });
    } catch (error) {
      setFailure(message(error));
      setBusy(false);
    }
  }
  return (
    <div className="paper">
      <h2>{row.registration}</h2>
      <p className="intro">
        {row.site} · {today} · Daily checklist
      </p>
      <p>
        {api.demo
          ? "Provisional v1 checklist for this asset type. This sample resets on reload."
          : "The server confirms the inspection date and assigns the active provisional checklist version when you start."}
      </p>
      {failure && (
        <p role="alert" className="problem">
          {failure}
        </p>
      )}
      {row.inspectionId ? (
        <Link className="primary" to={"/supervisor/inspections/" + row.inspectionId}>
          {row.status === "Submitted" ? "View record" : "Continue inspection"}
        </Link>
      ) : (
        <button className="primary" disabled={busy} onClick={start}>
          {busy ? "Starting…" : "Start inspection"}
          <ArrowRight size={16} />
        </button>
      )}
    </div>
  );
}
export function Assigned({ api, select = false }: { api: Inspections; select?: boolean }) {
  const [today] = useState(() => colomboDay(new Date()));
  const [params, setParams] = useSearchParams();
  const initial = Number(params.get("page"));
  const [page, setPage] = useState(
    Number.isSafeInteger(initial) && initial > 0 && initial < 100000 ? initial : 0,
  );
  const results = useQuery({
    queryKey: ["assigned", page],
    queryFn: () => api.today(page),
    retry: false,
    gcTime: 0,
  });
  if (results.isError) return <Retry error={results.error} retry={() => results.refetch()} />;
  if (!results.data) return <output>Loading assigned vehicles…</output>;
  const rows = results.data.slice(0, 25);
  const selected = rows.find((x) => x.id === params.get("vehicle"));
  return (
    <section className="inspection">
      <h1>{select ? "New inspection" : "Today's fleet"}</h1>
      <p className="subtitle">{today} · Sri Lanka</p>
      {!rows.length ? (
        <p className="intro">
          No assigned vehicles or equipment today. Ask your administrator to assign active vehicles
          or equipment to your account.
        </p>
      ) : select ? (
        <>
          <label className="paper">
            Vehicle
            <select
              value={selected?.id ?? ""}
              onChange={(e) => setParams({ vehicle: e.target.value, page: String(page) })}
            >
              <option value="">Select vehicle</option>
              {rows.map((v) => (
                <option value={v.id} key={v.id}>
                  {v.registration}
                </option>
              ))}
            </select>
          </label>
          {selected && <Start api={api} row={selected} key={selected.id} />}
          <Link className="minor" to="/supervisor">
            Back to fleet
          </Link>
        </>
      ) : (
        <div className="paper history">
          {rows.map((r) => (
            <Link
              key={r.id}
              to={
                "/supervisor/inspections/" +
                (r.inspectionId ?? "new?vehicle=" + r.id + "&page=" + page)
              }
            >
              <span>
                <strong>{r.registration}</strong>
                <small>
                  {r.site} · {r.status}
                </small>
              </span>
              <span>
                {r.status === "Submitted"
                  ? "View record"
                  : r.inspectionId
                    ? "Continue"
                    : "New inspection"}
              </span>
              <ChevronRight size={18} />
            </Link>
          ))}
        </div>
      )}
      <Pager
        page={page}
        next={results.data.length > 25}
        go={(n) => {
          setPage(n);
          setParams({ page: String(n) });
        }}
      />
    </section>
  );
}
