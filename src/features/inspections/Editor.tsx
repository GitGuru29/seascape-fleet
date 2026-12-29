import { usePhotos, Attachments, PhotoList } from "../evidence/Photos";
import { useEffect, useRef, useState } from "react";
import { Link, useBlocker } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Save as SaveIcon,
} from "lucide-react";
import {
  choiceLabels,
  fuelLabels,
  InspectionError,
  message,
  problems,
  timestamp,
  type Answer,
  type AnswerStyle,
  type Header,
  type Inspection,
  type Inspections,
  type Item,
  type Receipt,
} from "./model";

function DriverPicker({
  api,
  record,
  value,
  onChange,
}: {
  api: Inspections;
  record: Inspection;
  value: string | null;
  onChange: (id: string | null, label: string) => void;
}) {
  const drivers = useInfiniteQuery({
    queryKey: ["drivers", record.siteId],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.drivers(record.siteId, pageParam),
    getNextPageParam: (last, pages) => (last.length === 100 ? pages.length : undefined),
    retry: false,
  });
  const rows = drivers.data?.pages.flat() ?? [];
  return (
    <div>
      <label>
        Driver
        <select
          id="driver"
          value={value ?? ""}
          required
          onChange={(e) =>
            onChange(e.target.value || null, e.target.selectedOptions[0]?.text ?? "")
          }
        >
          <option value="">{drivers.isPending ? "Loading drivers…" : "Select driver"}</option>
          {value && !rows.some((x) => x.id === value) && (
            <option value={value}>{record.driver ?? "Check driver"}</option>
          )}
          {rows.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      {drivers.isError ? (
        <button className="minor" onClick={() => drivers.refetch()}>
          Could not load drivers. Retry
        </button>
      ) : (
        !drivers.isPending &&
        !rows.length && (
          <p role="alert">No active drivers at this site. Contact the administrator.</p>
        )
      )}
      {drivers.hasNextPage && (
        <button
          className="minor"
          disabled={drivers.isFetching}
          onClick={() => drivers.fetchNextPage()}
        >
          Load more drivers
        </button>
      )}
    </div>
  );
}
function Question({
  item,
  index,
  answerStyle,
  response,
  change,
  attach,
}: {
  item: Item;
  index: number;
  answerStyle: AnswerStyle;
  response: Answer | undefined;
  change: (value: Answer) => void;
  attach: () => void;
}) {
  const defect = response?.answer === "defect";
  const labels = choiceLabels(answerStyle, item.invertPolarity);
  const noteText =
    item.reviewNote ?? (item.code === "safe.grease_jack" ? "Verify terminology" : null);
  return (
    <fieldset className="question" id={item.id} tabIndex={-1}>
      <legend>
        <span>{String(index).padStart(2, "0")}</span> {item.label}
        {item.labelSi && <small lang="si"> · {item.labelSi}</small>}
        {noteText && <small> · {noteText}</small>}
      </legend>
      <div className="answers">
        {(["ok", "defect", "na"] as const)
          .filter((key) => key !== "na" || item.allowNa)
          .map((key) => (
            <label key={key} className={"choice answer-" + key}>
              <input
                type="radio"
                name={item.id}
                value={key}
                checked={response?.answer === key}
                onChange={() =>
                  change({ itemId: item.id, answer: key, remarks: response?.remarks ?? "" })
                }
              />
              <span>{labels[key]}</span>
            </label>
          ))}
      </div>
      {response && (
        <label className="remark">
          {defect ? "Describe the defect (required)" : "Remarks (optional)"}
          <textarea
            rows={defect ? 2 : 1}
            required={defect}
            maxLength={2000}
            value={response.remarks}
            onChange={(e) => change({ ...response, remarks: e.target.value })}
          />
        </label>
      )}
      <button className="minor add-item-photo" onClick={attach}>
        {defect && item.photoRequired ? "Attach required photo" : "Add photo"}
      </button>
    </fieldset>
  );
}
function Confirmation({
  result,
  demo,
  open,
}: {
  result: Receipt;
  demo: boolean;
  open: () => void;
}) {
  return (
    <section className="inspection receipt" aria-live="polite">
      <CheckCircle2 size={40} aria-hidden />
      <h1>{demo ? "Demo inspection submitted" : "Inspection submitted"}</h1>
      <p className="intro">{timestamp(result.submittedAt)} · Sri Lanka</p>
      <div className="paper">
        <span>Inspection reference</span>
        <strong>{result.reference}</strong>
        <p>
          {demo
            ? "This sample resets on reload. Check the mock register status in the record."
            : result.syncStatus === "done"
              ? "Saved in the local database. The register entry was synced."
              : result.syncStatus === "dead"
                ? "Saved in the local database. Register sync needs administrator attention."
                : "Saved in the local database. Register sync is pending."}
        </p>
      </div>
      <button className="primary" onClick={open}>
        View submitted record <ArrowRight size={16} />
      </button>
      <Link className="minor" to="/supervisor">
        Back to today's fleet
      </Link>
    </section>
  );
}
export function Editor({
  api,
  record,
  reload,
}: {
  api: Inspections;
  record: Inspection;
  reload: () => void;
}) {
  const items = record.template.items;
  const sections = Array.from(new Set(items.map((i) => i.section)));
  const [active, setActive] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>(() =>
    record.answers.map((a) => ({ ...a, remarks: a.remarks ?? "" })),
  );
  const isHours = record.template.meterType === "hours";
  const isForklift = record.template.code === "demo-forklift";
  const [header, setHeader] = useState<Header>({
    driverId: record.driverId,
    mileageKm: record.mileageKm,
    additionalRemarks: record.additionalRemarks ?? "",
    attested: record.attested,
    ...(isHours
      ? {
          shift: record.shift ?? "day",
          meterHours: record.meterHours ?? null,
          fuelLevel: record.fuelLevel ?? null,
          technicianName: record.technicianName ?? null,
        }
      : {}),
  });
  const [driverLabel, setDriverLabel] = useState(record.driver);
  const [km, setKm] = useState(String(record.mileageKm ?? ""));
  const [hoursInput, setHoursInput] = useState(
    record.meterHours !== undefined && record.meterHours !== null ? String(record.meterHours) : "",
  );
  const [dirty, setDirty] = useState(false);
  const [version, setVersion] = useState(record.version);
  const [saved, setSaved] = useState(record.version > 1 ? record.updatedAt : "");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [submittedElsewhere, setSubmittedElsewhere] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [showIssues, setShowIssues] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const lock = useRef(false);
  const media = usePhotos(api, record);
  const unsaved = dirty || media.working || !!media.pending;
  function validate(final: boolean) {
    const issues = problems(items, header, answers, final, media.photos);
    if (final && media.blocked)
      issues.push({
        title: "Check pending or failed evidence before submitting.",
        target: "evidence",
      });
    return issues;
  }
  const issues = validate(reviewing);
  const defects = answers.filter((a) => a.answer === "defect");
  useBlocker(
    () =>
      lock.current ||
      media.working ||
      (unsaved && !window.confirm("Discard unsaved changes to this inspection?")),
  );
  useEffect(() => {
    if (!unsaved && !busy) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved, busy]);
  function jump(target: string) {
    const item = items.find((i) => i.id === target);
    if (target !== "attestation" && target !== "issues" && target !== "review") setReviewing(false);
    if (item) setActive(sections.indexOf(item.section));
    requestAnimationFrame(() => {
      const node = document.getElementById(target);
      node?.focus({ preventScroll: true });
      node?.scrollIntoView({ block: "start" });
    });
  }
  function edit(change: Partial<Header>) {
    setHeader((h) => ({ ...h, attested: false, ...change }));
    setDirty(true);
    if (!conflict) setFailure("");
  }
  function setChoice(answer: Answer) {
    edit({});
    setAnswers((old) => [...old.filter((a) => a.itemId !== answer.itemId), answer]);
  }
  function section(index: number) {
    setActive(index);
    requestAnimationFrame(() => jump("section-" + index));
  }
  function review() {
    setReviewing(true);
    setFailure("");
    setShowIssues(true);
    jump(validate(true).length ? "issues" : "review");
  }
  async function persist(final: boolean) {
    if (lock.current || conflict) return;
    if (validate(final).length) {
      setShowIssues(true);
      jump("issues");
      return;
    }
    lock.current = true;
    setBusy(true);
    setFailure("");
    try {
      let expected = version;
      if (dirty || !saved) {
        const result = await api.save({ id: record.id, expectedVersion: version, header, answers });
        expected = result.draftVersion;
        setVersion(expected);
        setSaved(result.updatedAt);
        setDirty(false);
      }
      if (final) setReceipt(await api.submit(record.id, expected));
    } catch (error) {
      if (error instanceof InspectionError && error.code === "ALREADY_INSPECTED")
        setSubmittedElsewhere(true);
      setFailure(
        error instanceof InspectionError && error.code === "INTERRUPTED"
          ? final
            ? "Submission was not confirmed. Retry this inspection to retrieve the same receipt if it was saved."
            : "Save was not confirmed. Your edits are still here. Retry the save."
          : message(error),
      );
      if (error instanceof InspectionError && error.code === "DRAFT_CONFLICT") setConflict(true);
      jump("issues");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (receipt) return <Confirmation result={receipt} demo={api.demo} open={reload} />;
  return (
    <section className="inspection">
      <Link className="minor" to="/supervisor">
        <ArrowLeft size={16} /> Today's fleet
      </Link>
      <div className="inspect-title">
        <div>
          <h1>{reviewing ? "Review inspection" : "Daily inspection"}</h1>
          <p className="subtitle">
            {record.date} · {record.site} · Provisional v{record.template.version}
          </p>
        </div>
        <strong>{record.registration}</strong>
      </div>
      <div className="completion">
        <span>
          {answers.length} of {items.length} answered
        </span>
        <span>
          {defects.length} defect{defects.length === 1 ? "" : "s"}
        </span>
        <progress max={items.length} value={answers.length} aria-label="Checklist progress" />
      </div>
      <div id="issues" tabIndex={-1}>
        {failure && (
          <div role="alert" className="problem">
            {failure}
          </div>
        )}
        {submittedElsewhere && (
          <Link to="/supervisor/history" className="minor">
            Check your submitted records
          </Link>
        )}
        {conflict && (
          <button
            className="minor"
            onClick={() => {
              if (!dirty || window.confirm("Discard your edits and load the saved draft?"))
                reload();
            }}
          >
            Reload saved draft
          </button>
        )}
        {showIssues && issues.length > 0 && (
          <div className="problem" role="alert">
            <strong>
              <AlertCircle size={17} aria-hidden /> {issues.length} item
              {issues.length === 1 ? "" : "s"} to complete
            </strong>
            <ul>
              {issues.map((x) => (
                <li key={x.title + x.target}>
                  <button onClick={() => jump(x.target)}>{x.title}</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <fieldset disabled={busy || submittedElsewhere} className="workarea">
        {!reviewing ? (
          <>
            <div className="paper header-fields">
              <DriverPicker
                api={api}
                record={record}
                value={header.driverId}
                onChange={(driverId, label) => {
                  setDriverLabel(driverId ? label : null);
                  edit({ driverId });
                }}
              />
              {isHours ? (
                <>
                  <label>
                    Shift
                    <select
                      id="shift"
                      value={header.shift ?? "day"}
                      onChange={(e) => edit({ shift: e.target.value as "day" | "night" })}
                    >
                      <option value="day">Day shift</option>
                      <option value="night">Night shift</option>
                    </select>
                  </label>
                  <label>
                    Actual hours (optional)
                    <input
                      id="meter-hours"
                      type="text"
                      inputMode="decimal"
                      maxLength={10}
                      placeholder="e.g. 1250.5"
                      value={hoursInput}
                      onChange={(e) => {
                        const v = e.target.value;
                        setHoursInput(v);
                        edit({
                          meterHours:
                            v === "" ? null : /^[0-9]+(?:\.[0-9])?$/.test(v) ? Number(v) : NaN,
                        });
                      }}
                    />
                  </label>
                  {isForklift && (
                    <label>
                      Diesel level (optional)
                      <select
                        id="fuel-level"
                        value={
                          header.fuelLevel !== undefined && header.fuelLevel !== null
                            ? String(header.fuelLevel)
                            : ""
                        }
                        onChange={(e) =>
                          edit({ fuelLevel: e.target.value === "" ? null : Number(e.target.value) })
                        }
                      >
                        <option value="">Not recorded</option>
                        {fuelLabels.map((label, idx) => (
                          <option key={label} value={idx}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label>
                    Technician name (optional)
                    <input
                      id="technician-name"
                      type="text"
                      maxLength={120}
                      value={header.technicianName ?? ""}
                      onChange={(e) =>
                        edit({ technicianName: e.target.value.trim() ? e.target.value : null })
                      }
                    />
                  </label>
                </>
              ) : (
                <label>
                  Odometer in km (optional)
                  <input
                    id="odometer"
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="Whole kilometres"
                    value={km}
                    onChange={(e) => {
                      const v = e.target.value;
                      setKm(v);
                      edit({ mileageKm: v === "" ? null : /^[0-9]+$/.test(v) ? Number(v) : NaN });
                    }}
                  />
                </label>
              )}
            </div>
            {sections.map((sectionName, n) => {
              const group = items.filter((i) => i.section === sectionName);
              return (
                <div
                  key={sectionName}
                  className={"group-paper" + (active === n ? " expanded" : "")}
                >
                  <button
                    className="section-name"
                    id={"section-" + n}
                    onClick={() => setActive(active === n ? -1 : n)}
                    aria-expanded={active === n}
                  >
                    {sectionName}
                    <span>
                      {group.filter((k) => answers.some((a) => a.itemId === k.id)).length} /{" "}
                      {group.length}
                    </span>
                    <ChevronDown size={18} />
                  </button>
                  {active === n &&
                    group.map((k) => (
                      <Question
                        key={k.id}
                        index={items.indexOf(k) + 1}
                        item={k}
                        answerStyle={record.template.answerStyle}
                        response={answers.find((a) => a.itemId === k.id)}
                        change={setChoice}
                        attach={() => {
                          media.setItem(k.id);
                          jump("evidence");
                        }}
                      />
                    ))}
                </div>
              );
            })}
            <div className="paper">
              <label>
                Additional remarks (optional)
                <textarea
                  maxLength={4000}
                  rows={3}
                  value={header.additionalRemarks}
                  onChange={(e) => edit({ additionalRemarks: e.target.value })}
                />
              </label>
            </div>
            <Attachments api={api} record={record} control={media} />
          </>
        ) : (
          <section id="review" tabIndex={-1} className="paper">
            <h2>Before you submit</h2>
            <p className="intro">Review the entries below. Submitted answers will be locked.</p>
            <p>Driver · {driverLabel || "Not selected"}</p>
            {isHours ? (
              <>
                <p>Shift · {(header.shift ?? "day") === "night" ? "Night shift" : "Day shift"}</p>
                <p>
                  Actual hours ·{" "}
                  {header.meterHours === null || header.meterHours === undefined
                    ? "No reading"
                    : hoursInput + " hrs"}
                </p>
                {isForklift && (
                  <p>
                    Diesel level ·{" "}
                    {header.fuelLevel === null || header.fuelLevel === undefined
                      ? "Not recorded"
                      : fuelLabels[header.fuelLevel]}
                  </p>
                )}
                {header.technicianName && <p>Technician · {header.technicianName}</p>}
              </>
            ) : (
              <p>Odometer · {header.mileageKm === null ? "No reading" : km + " km"}</p>
            )}
            <p>Additional remarks · {header.additionalRemarks || "None"}</p>
            <h3>Evidence</h3>
            <PhotoList api={api} record={record} control={media} />
            <div className="review-list">
              {items.map((k) => {
                const a = answers.find((a) => a.itemId === k.id);
                const labels = choiceLabels(record.template.answerStyle, k.invertPolarity);
                return (
                  <button key={k.id} onClick={() => jump(k.id)}>
                    <span>
                      {k.label}
                      {a?.remarks && <small>{a.remarks}</small>}
                    </span>
                    <strong className={a?.answer === "defect" ? "negative" : ""}>
                      {a ? labels[a.answer] : "Unanswered"}
                    </strong>
                  </button>
                );
              })}
            </div>
            <label className="attestation">
              <input
                id="attestation"
                type="checkbox"
                checked={header.attested}
                onChange={(e) => edit({ attested: e.target.checked })}
              />{" "}
              I confirm I performed this inspection.
            </label>
            <small>Supervisor · {record.supervisor}</small>
          </section>
        )}
        <div className="action-bar">
          <output>
            {busy
              ? "Waiting for confirmation…"
              : dirty
                ? "Unsaved changes"
                : saved
                  ? (api.demo ? "Saved in demo · " : "Draft saved · ") + timestamp(saved)
                  : "Draft started"}
          </output>
          <div>
            {reviewing ? (
              <button
                className="secondary"
                onClick={() => {
                  setReviewing(false);
                  setShowIssues(false);
                }}
              >
                Edit answers
              </button>
            ) : (
              <button className="secondary" disabled={conflict} onClick={() => persist(false)}>
                <SaveIcon size={16} /> Save draft
              </button>
            )}
            {!reviewing && active > 0 && (
              <button
                className="previous"
                aria-label="Previous section"
                onClick={() => section(active - 1)}
              >
                <ArrowLeft size={18} />
              </button>
            )}
            {reviewing ? (
              <button
                className="primary"
                disabled={!!issues.length || conflict}
                onClick={() => persist(true)}
              >
                Submit inspection
              </button>
            ) : active < sections.length - 1 && answers.length < items.length ? (
              <button className="primary" onClick={() => section(active + 1)}>
                Next section <ArrowRight size={16} />
              </button>
            ) : (
              <button className="primary" onClick={review}>
                Review <ArrowRight size={16} />
              </button>
            )}
          </div>
        </div>
      </fieldset>
    </section>
  );
}
