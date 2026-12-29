export const columns = {
  Inspections: [
    "inspection_id",
    "reference",
    "local_date",
    "submitted_utc",
    "vehicle_id",
    "registration_snapshot",
    "site_snapshot",
    "supervisor_id",
    "supervisor_name",
    "driver_snapshot",
    "mileage_km",
    "template_code",
    "version",
    "result",
    "defect_count",
    "additional_remarks",
    "attested",
  ],
  "Checklist Responses": [
    "response_key",
    "inspection_id",
    "reference",
    "item_code",
    "section",
    "label_snapshot",
    "answer",
    "remarks",
  ],
  Evidence: [
    "photo_id",
    "inspection_id",
    "reference",
    "item_code",
    "mime",
    "bytes",
    "sha256",
  ],
  "Defect Events": [
    "event_key",
    "defect_id",
    "inspection_id",
    "item_code",
    "state",
    "actor_ref",
    "note",
    "utc_time",
  ],
  Corrections: [
    "correction_id",
    "inspection_id",
    "reason",
    "summary",
    "actor_ref",
    "utc_time",
  ],
};
export type Tab = keyof typeof columns;
export type Cell = string | boolean | number;
export type Row = { tab: Tab; row: number; values: Cell[] };
export type Json = Record<string, unknown>;
export type Rpc = (name: string, args: Json) => Promise<Json>;
export type Sheets = {
  read: (book: string, rows: Row[]) => Promise<Cell[][]>;
  write: (book: string, rows: Row[]) => Promise<void>;
};
export class ProviderError extends Error {
  code: string;
  retryable: boolean;
  after: number;
  constructor(code: string, retryable = false, after = 0) {
    super(code);
    this.code = code;
    this.retryable = retryable;
    this.after = after;
  }
}
// Caller must have committed the destination row numbers before the first network request.
export async function mirror(sheets: Sheets, book: string, rows: Row[]) {
  if (
    !rows.length || rows.length > 106 ||
    rows.some((r) =>
      !Object.hasOwn(columns, r.tab) || !Number.isSafeInteger(r.row) ||
      r.row < 2 || r.values.length !== columns[r.tab].length || !r.values[0]
    )
  ) throw new ProviderError("INVALID_ROWS");
  const old = await sheets.read(book, rows);
  if (old.length !== rows.length) {
    throw new ProviderError("INCOMPLETE_READ", true);
  }
  const changes = rows.filter(({ values }, i) => {
    const cells = old[i]!;
    if (cells.some((c) => c !== "") && cells[0] !== values[0]) {
      throw new ProviderError("ROW_DRIFT");
    }
    return values.some((value, j) => value !== (cells[j] ?? ""));
  });
  if (changes.length) await sheets.write(book, changes);
  return changes.length;
}
export function memorySheets() {
  const cells = new Map<string, Cell[]>();
  const key = (book: string, r: Row) => [book, r.tab, r.row].join("/");
  const sheets: Sheets = {
    read(book, rows) {
      return Promise.resolve(rows.map((r) => cells.get(key(book, r)) ?? []));
    },
    write(book, rows) {
      for (const r of rows) cells.set(key(book, r), [...r.values]);
      return Promise.resolve();
    },
  };
  return { sheets, cells };
}
export function mockSheets(rpc: Rpc): Sheets {
  return {
    async read(book, rows) {
      return (await rpc("mock_sheet", {
        p_book: book,
        p_rows: rows,
        p_write: false,
      })).values as Cell[][];
    },
    async write(book, rows) {
      await rpc("mock_sheet", { p_book: book, p_rows: rows, p_write: true });
    },
  };
}
export function retryDelay(
  attempt: number,
  after: number,
  jitter = Math.random(),
) {
  return Math.max(
    after,
    Math.min(14400, Math.ceil(60 * 2 ** (attempt - 1) * (1 + jitter * .25))),
  );
}
export type Job = {
  id: string;
  token: string;
  attempts: number;
  reconciling?: boolean;
};
export async function runWorker(
  rpc: Rpc,
  sheets: Sheets,
  mode: "mock" | "google",
  reconcile = false,
) {
  const counts = { done: 0, retry: 0, dead: 0, stale: 0, repaired: 0 };
  const claimed = await rpc("claim_sync_jobs", {
    p_worker: crypto.randomUUID(),
    p_limit: 3,
    p_reconcile: reconcile,
    p_mode: mode,
  });
  for (const job of claimed.jobs as Job[]) {
    const checking = job.reconciling ?? reconcile;
    const args = { p_job: job.id, p_token: job.token };
    let code: string | null = null, delay = 0, changed = 0;
    let state: "done" | "retry" | "dead" = "done";
    try {
      const packet = await rpc("sync_packet", args);
      if (!packet.book) throw new ProviderError("SETUP_REQUIRED");
      changed = await mirror(sheets, String(packet.book), packet.rows as Row[]);
    } catch (e) {
      const problem = e instanceof ProviderError
        ? e
        : new ProviderError("TEMPORARY", true);
      code = problem.code;
      state = problem.retryable && job.attempts < 8 ? "retry" : "dead";
      delay = retryDelay(job.attempts, problem.after);
    }
    // The result is advisory unless this worker still owns the lease.
    const result = await rpc("settle_sync_job", {
      ...args,
      p_state: state,
      p_delay: delay,
      p_error: code,
      p_repaired: checking && changed > 0,
    });
    if (!result.accepted) counts.stale++;
    else {
      counts[state]++;
      if (checking && changed) counts.repaired++;
    }
  }
  return counts;
}
