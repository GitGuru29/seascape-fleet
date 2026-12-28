import { useEffect, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronRight,
  CircleDashed,
  Clock3,
  Search,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Dialog } from "../../components/Dialog";
import { dayLabel } from "../../lib/dates";
import { filterFleet, filters, vehicles, type Filter, type Status, type Vehicle } from "./demo";
import { VehicleArt } from "./VehicleArt";
import template from "../../../docs/demo-road-v1.json";

const icons = { Submitted: Check, "In progress": Clock3, "Not started": CircleDashed };
const total = template.roadChecklist.items.length;
function Badge({ status }: { status: Status }) {
  const Icon = icons[status];
  return (
    <span className={"status " + status.toLowerCase().replace(" ", "-")}>
      <Icon aria-hidden size={14} />
      {status}
    </span>
  );
}
function VehicleDetails({
  showStatus,
  item,
  close,
  checklist,
}: {
  showStatus: boolean;
  item: Vehicle;
  close: () => void;
  checklist?: string | undefined;
}) {
  return (
    <Dialog title={item.id} close={close}>
      <div className="detail-image">
        <VehicleArt vehicle={item} />
      </div>
      <dl>
        <div>
          <dt>Vehicle</dt>
          <dd>{item.name}</dd>
        </div>
        <div>
          <dt>Site</dt>
          <dd>{item.site ?? "Demo depot"}</dd>
        </div>
        {showStatus && (
          <>
            <div>
              <dt>Inspection</dt>
              <dd>
                <Badge status={item.status} />
              </dd>
            </div>
            <div>
              <dt>Checklist items</dt>
              <dd>
                {item.answered} of {total} answered
              </dd>
            </div>
          </>
        )}
      </dl>
      <p>Sample vehicle only. Inspection entry and submission are unavailable in this preview.</p>
      {checklist && (
        <Link className="primary" to={checklist}>
          View road checklist <ArrowRight size={17} />
        </Link>
      )}
    </Dialog>
  );
}
type View = "today" | "history" | "directory" | "overview" | "records";
const titles: Record<View, string> = {
  today: "Today's fleet",
  history: "Inspection history",
  directory: "Vehicles",
  overview: "Fleet overview",
  records: "Submitted inspections",
};

export function Fleet({
  view,
  assigned = vehicles,
}: {
  view: View;
  assigned?: readonly Vehicle[];
}) {
  const [today, setToday] = useState(() => dayLabel(new Date()));
  useEffect(() => {
    const timer = window.setInterval(() => setToday(dayLabel(new Date())), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All vehicles");
  const [selected, setSelected] = useState<Vehicle | null>(null);
  const isToday = view === "today";
  const directory = view === "directory";
  const own = isToday || view === "history";
  const dataset = isToday
    ? assigned
    : directory
      ? vehicles
      : vehicles.filter((v) => v.status === "Submitted");
  const rows = filterFleet(dataset, filter, query);
  return (
    <>
      <section aria-labelledby="page-title">
        <div className="heading-row">
          <div>
            <h1 id="page-title">{titles[view]}</h1>
            <p className="subtitle">
              <CalendarDays size={16} aria-hidden />
              {today}
            </p>
          </div>
          <div className="search">
            <Search size={19} aria-hidden />
            <input
              aria-label="Search vehicles"
              type="text"
              placeholder="Search vehicles"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button
                aria-label="Clear search"
                className="icon-button"
                onClick={() => setQuery("")}
              >
                <X size={17} />
              </button>
            )}
          </div>
        </div>
        {isToday ? (
          <fieldset className="filters" aria-label="Inspection status">
            {filters.map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f}
                <span>{filterFleet(dataset, f, query).length}</span>
              </button>
            ))}
          </fieldset>
        ) : (
          <p className="intro">
            {directory
              ? "Demo depot · Road vehicles"
              : "Submitted sample records only. No operating schedule is configured."}
          </p>
        )}
        <output className="sr-only">{rows.length} vehicles shown</output>
        <div className="vehicle-grid">
          {rows.map((v) => (
            <button
              key={v.id}
              className="vehicle"
              onClick={() => setSelected(v)}
              aria-haspopup="dialog"
            >
              <div className="vehicle-scene">
                {!directory && <Badge status={v.status} />}
                <VehicleArt vehicle={v} />
              </div>
              <div className="vehicle-label">
                <div>
                  <strong>{v.id}</strong>
                  <span>{v.name}</span>
                </div>
                <span className="arrow">
                  <ChevronRight size={19} aria-hidden />
                </span>
              </div>
            </button>
          ))}
        </div>
        {!rows.length && (
          <div className="empty">
            <Search aria-hidden />
            <h2>{dataset.length ? "No matching vehicles" : "No assigned vehicles today"}</h2>
            <button
              onClick={() => {
                setQuery("");
                setFilter("All vehicles");
              }}
            >
              Clear filters
            </button>
          </div>
        )}
        <p className="footnote">
          Sample inspections ·{" "}
          {isToday ? "Select a vehicle to view its details." : "All records are fictional."}
        </p>
      </section>
      {selected && (
        <VehicleDetails
          showStatus={!directory}
          item={selected}
          close={() => setSelected(null)}
          checklist={own ? "/supervisor/checklist" : undefined}
        />
      )}
    </>
  );
}
