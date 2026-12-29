import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, RefreshCw } from "lucide-react";
import { message, timestamp } from "../inspections/model";
import { formatBytes, formatLag, type Reporting } from "./api";

const alertText = {
  normal: "Within threshold",
  warning_70: "70% threshold reached — investigate growth",
  high_85: "85% threshold reached — company plan needed",
  critical_95: "95% threshold reached — restrict nonessential uploads",
} as const;

const modeText = {
  mock: "Local mock adapter",
  google: "Google Drive & Sheets",
  unconfigured: "Not configured",
} as const;

export function HealthView({ reporting }: { reporting: Reporting }) {
  const cache = useQueryClient();
  const [busyJob, setBusyJob] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const query = useQuery({
    queryKey: ["integration-health", reporting.role, reporting.demo],
    queryFn: () => reporting.health(),
    retry: false,
    gcTime: 0,
  });
  const data = query.data;

  async function retryJob(jobId: string) {
    if (busyJob) return;
    setBusyJob(jobId);
    setActionError("");
    setNotice("");
    try {
      await reporting.requeue(jobId, crypto.randomUUID());
      setNotice("Job queued for retry on the next worker cycle.");
      void cache.invalidateQueries({ queryKey: ["integration-health"] });
    } catch (err) {
      setActionError(message(err));
    } finally {
      setBusyJob("");
    }
  }

  return (
    <section className="reporting-page" aria-labelledby="page-title">
      <div className="heading-row">
        <div>
          <h1 id="page-title">Integration health</h1>
          <p className="subtitle">
            <Activity size={16} aria-hidden />
            {reporting.role === "admin"
              ? "Queue status, storage metrics and retry controls"
              : "Read-only integration summary"}
          </p>
        </div>
        <button
          className="secondary"
          type="button"
          onClick={() => {
            setActionError("");
            setNotice("");
            void query.refetch();
          }}
        >
          <RefreshCw size={16} aria-hidden /> Refresh
        </button>
      </div>

      {actionError && (
        <p role="alert" className="problem">
          {actionError}
        </p>
      )}
      {notice && <output className="saved">{notice}</output>}

      {query.isError ? (
        <div role="alert" className="problem">
          {message(query.error)}{" "}
          <button type="button" onClick={() => query.refetch()}>
            Retry
          </button>
        </div>
      ) : !data ? (
        <output>Loading integration health…</output>
      ) : (
        <>
          <p className="notice">
            Mode: <strong>{modeText[data.mode]}</strong>
            {data.demoEnabled ? " · Demo activation enabled" : ""} · Last checked{" "}
            {timestamp(data.checkedAt)}. No credentials, tokens or Drive IDs are exposed here.
          </p>

          <div className="kpi-grid">
            <div className="kpi-card">
              <span>Pending / Retry</span>
              <strong>
                {data.queue.pending} / {data.queue.retry}
              </strong>
              <small>Processing: {data.queue.processing}</small>
            </div>
            <div className="kpi-card">
              <span>Needs attention</span>
              <strong className={data.queue.dead > 0 ? "negative" : ""}>{data.queue.dead}</strong>
              <small>Max attempts seen: {data.queue.maxAttempts}</small>
            </div>
            <div className="kpi-card">
              <span>Synced</span>
              <strong>{data.queue.done}</strong>
              <small>
                {data.queue.lastCompletedAt
                  ? "Last: " + timestamp(data.queue.lastCompletedAt)
                  : "No completed jobs yet"}
              </small>
            </div>
            <div className="kpi-card">
              <span>Queue lag</span>
              <strong>{formatLag(data.queue.lagSeconds)}</strong>
              <small>
                {data.queue.lastReconciledAt
                  ? "Reconciled: " + timestamp(data.queue.lastReconciledAt)
                  : "No reconciliation recorded"}
              </small>
            </div>
          </div>

          <section className="paper">
            <h2>Storage &amp; capacity snapshot</h2>
            <p className="intro">
              Estimates against free-tier reference limits. No automatic upgrades or deletions run.
            </p>
            <div className="meter-list">
              <div className="meter">
                <div className="meter-head">
                  <strong>Database size</strong>
                  <span>
                    {formatBytes(data.storage.dbBytes)} / {formatBytes(data.storage.dbQuotaBytes)} (
                    {data.storage.dbAlert.percent}%)
                  </span>
                </div>
                <progress max={100} value={Math.min(100, data.storage.dbAlert.percent)} />
                <small className={"alert-" + data.storage.dbAlert.level}>
                  {alertText[data.storage.dbAlert.level]}
                </small>
              </div>
              <div className="meter">
                <div className="meter-head">
                  <strong>Ready photo evidence (Drive share reference)</strong>
                  <span>
                    {formatBytes(data.storage.photoBytes)} /{" "}
                    {formatBytes(data.storage.driveQuotaBytes)} ({data.storage.driveAlert.percent}%)
                  </span>
                </div>
                <progress max={100} value={Math.min(100, data.storage.driveAlert.percent)} />
                <small className={"alert-" + data.storage.driveAlert.level}>
                  {alertText[data.storage.driveAlert.level]} · {data.storage.readyPhotos} ready ·{" "}
                  {data.storage.reservedPhotos} reserved · {data.storage.failedPhotos} failed ·{" "}
                  {data.storage.orphanReviewPending} orphan reviews pending
                </small>
              </div>
            </div>
          </section>

          <section className="paper">
            <h2>Sanitized error summary</h2>
            {!data.errorSummary.length ? (
              <p>No retrying or dead jobs recorded.</p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Jobs</th>
                      <th>Latest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.errorSummary.map((e, i) => (
                      <tr key={(e.code ?? "unknown") + i}>
                        <td>
                          <code>{e.code ?? "INTERNAL_ERROR"}</code>
                        </td>
                        <td>{e.count}</td>
                        <td>{e.latestAt ? timestamp(e.latestAt) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {data.canRetry && (
            <section className="paper">
              <h2>Retry queue (administrator only)</h2>
              {!data.jobs.length ? (
                <p>No retryable or dead jobs require action.</p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Inspection</th>
                        <th>Event</th>
                        <th>State</th>
                        <th>Attempts</th>
                        <th>Error</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.jobs.map((job) => (
                        <tr key={job.id}>
                          <td>{job.reference ?? job.inspectionId.slice(0, 8)}</td>
                          <td>{job.eventKind}</td>
                          <td>{job.state}</td>
                          <td>{job.attempts}</td>
                          <td>
                            <code>{job.lastError ?? "—"}</code>
                          </td>
                          <td>
                            <button
                              className="secondary"
                              type="button"
                              disabled={busyJob === job.id}
                              onClick={() => retryJob(job.id)}
                            >
                              {busyJob === job.id ? "Queuing…" : "Retry job"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {data.workbooks.length > 0 && (
                <p className="footnote">
                  Configured workbook years: {data.workbooks.map((w) => w.period).join(", ")} (IDs
                  stay server-side).
                </p>
              )}
            </section>
          )}

          <section className="paper">
            <h2>Reconnect &amp; recovery instructions</h2>
            <ol className="guide-list">
              <li>
                Keep OAuth client credentials, refresh token and worker secret exclusively in the
                server secret store. Never paste tokens into the website or source control.
              </li>
              <li>
                If sync jobs report <code>INVALID_GRANT</code> or <code>AUTH_REVOKED</code>, have
                the designated company owner re-run the isolated consent flow documented in{" "}
                <code>docs/INTEGRATIONS.md</code> and import the rotated secret.
              </li>
              <li>
                If a row key mismatch occurs, stop automatic writes and reconcile the annual
                workbook manually before requeuing jobs.
              </li>
              <li>
                Verify backup restores in an isolated environment and confirm free-tier quotas in
                Supabase and Google Cloud before authorizing capacity changes.
              </li>
            </ol>
          </section>
        </>
      )}
    </section>
  );
}
