import { usePhotos, PhotoList } from "../evidence/Photos";
import { useState } from "react";
import { ArrowLeft, Printer } from "lucide-react";
import { Link } from "react-router-dom";
import {
  choiceLabels,
  fuelLabels,
  message,
  stateNames,
  nextState,
  timestamp,
  type Inspection,
  type Inspections,
} from "./model";

function Append({
  api,
  record,
  defect,
  reload,
}: {
  api: Inspections;
  record: Inspection;
  defect?: Inspection["defects"][number];
  reload: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const state = defect ? nextState[defect.state] : null;
  if (defect && !state) return null;
  return (
    <form
      className="append"
      onChange={() => setKey(crypto.randomUUID())}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const values = new FormData(e.currentTarget);
        const note = String(values.get("note") ?? "").trim();
        const reason = String(values.get("reason") ?? "").trim();
        if (!note || (!defect && !reason)) {
          setError("Complete the required fields.");
          return;
        }
        setBusy(true);
        setError("");
        try {
          if (defect && state)
            await api.review({ defectId: defect.id, newState: state, note, idempotencyKey: key });
          else
            await api.correct({
              inspectionId: record.id,
              reason,
              correction: { additionalRemarks: note },
              idempotencyKey: key,
            });
          reload();
        } catch (e) {
          setError(message(e));
          setBusy(false);
        }
      }}
    >
      {!defect && (
        <label>
          Reason for correction
          <input name="reason" maxLength={2000} required disabled={busy} />
        </label>
      )}
      <label>
        {defect ? "Review note" : "Corrected additional remarks"}
        <textarea name="note" rows={2} maxLength={defect ? 2000 : 4000} required disabled={busy} />
      </label>
      {error && (
        <p role="alert" className="problem">
          {error}
        </p>
      )}
      <button className="secondary" disabled={busy}>
        {busy ? "Saving…" : state ? "Move to " + stateNames[state] : "Append correction"}
      </button>
    </form>
  );
}
export function Detail({
  api,
  record: i,
  reload,
}: {
  api: Inspections;
  record: Inspection;
  reload: () => void;
}) {
  const media = usePhotos(api, i);
  const history =
    api.role === "supervisor"
      ? "/supervisor/history"
      : api.role === "admin"
        ? "/admin/inspections"
        : "/executive/inspections";
  return (
    <article className="inspection record">
      <div className="links">
        <Link className="minor" to={history}>
          <ArrowLeft size={17} /> History
        </Link>
        <button className="minor" onClick={() => window.print()}>
          <Printer size={17} /> Print
        </button>
      </div>
      <h1>{i.reference}</h1>
      <p className="subtitle">
        {api.demo ? "Demo submission" : "Submitted"} · {timestamp(i.submittedAt!)} · Sri Lanka
      </p>
      <section className="paper">
        <h2>
          {i.registration} · {i.site}
        </h2>
        <dl>
          {[
            ["Inspection date", i.date],
            ["Supervisor", i.supervisor],
            ["Driver", i.driver],
            ...(i.template.meterType === "hours"
              ? [
                  ["Shift", (i.shift ?? "day") === "night" ? "Night shift" : "Day shift"],
                  [
                    "Actual hours",
                    i.meterHours === null || i.meterHours === undefined
                      ? "No reading"
                      : i.meterHours + " hrs",
                  ],
                  ...(i.fuelLevel !== null && i.fuelLevel !== undefined
                    ? [["Diesel level", fuelLabels[i.fuelLevel]]]
                    : []),
                  ...(i.technicianName ? [["Technician", i.technicianName]] : []),
                ]
              : [["Odometer", i.mileageKm === null ? "No reading" : i.mileageKm + " km"]]),
            [i.template.title ?? "Road checklist", "Provisional v" + i.template.version],
            ["Attested", i.attested ? "Yes" : "No"],
            ["Defects", String(i.defects.length)],
          ].map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p className="intro">Additional remarks</p>
        <p>{i.additionalRemarks || "None"}</p>
      </section>
      <section className="paper evidence">
        <h2>Photo evidence</h2>
        <PhotoList api={api} record={i} control={media} />
      </section>
      {i.defects.map((d) => (
        <section className="paper" key={d.id}>
          <h2 className="negative">
            {i.template.items.find((k) => k.id === d.itemId)?.label} · {stateNames[d.state]}
          </h2>
          <p>{i.answers.find((a) => a.itemId === d.itemId)?.remarks}</p>
          {d.events.map((event, n) => (
            <div className="event" key={n}>
              <strong>{stateNames[event.state]}</strong>
              <p>{event.note}</p>
              <small>
                {timestamp(event.at)} · Staff {event.actor.slice(0, 8)}
              </small>
            </div>
          ))}
          {api.role !== "supervisor" && <Append api={api} record={i} defect={d} reload={reload} />}
        </section>
      ))}
      <section className="paper">
        <h2>Original answers</h2>
        <div className="review-list">
          {i.template.items.map((k) => {
            const a = i.answers.find((a) => a.itemId === k.id);
            const labels = choiceLabels(i.template.answerStyle, k.invertPolarity);
            return (
              <div key={k.id}>
                <span>
                  {k.label}
                  {k.labelSi && <small lang="si">{k.labelSi}</small>}
                  {a?.remarks && <small>{a.remarks}</small>}
                </span>
                <strong className={a?.answer === "defect" ? "negative" : ""}>
                  {a ? labels[a.answer] : "Unanswered"}
                </strong>
              </div>
            );
          })}
        </div>
      </section>
      <section className="paper">
        <h2>Corrections</h2>
        {!i.corrections.length && <p>No corrections recorded.</p>}
        {i.corrections.length >= 100 && <p>Showing the latest 100 corrections.</p>}
        {i.corrections.map((c) => (
          <div key={c.id} className="event">
            <strong>{c.reason}</strong>
            <p>{c.correction.additionalRemarks}</p>
            <small>
              {timestamp(c.at)} · Staff {c.actor.slice(0, 8)}
            </small>
          </div>
        ))}
        {api.role === "senior" && <Append api={api} record={i} reload={reload} />}
      </section>
    </article>
  );
}
