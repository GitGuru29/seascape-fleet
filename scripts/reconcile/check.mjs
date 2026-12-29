// Owner-operated annual register review. Only read key columns. Never print keys or credentials.
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { googleClient, workbookMime } from "../../supabase/functions/_shared/google.ts";
import { columns } from "../../supabase/functions/_shared/mirror.ts";

const block = 2000;
export async function compareKeys(end, expected, observed) {
  const report = { mapped: 0, filled: 0, missing: 0, unexpected: 0, changed: 0 };
  if (!Number.isSafeInteger(end) || end < 1) throw new Error("Invalid grid");
  for (let start = 2; start <= end; start += block) {
    const stop = Math.min(start + block - 1, end);
    const keys = await expected(start, stop);
    const actual = await observed(start, stop);
    if (actual.length > stop - start + 1) throw new Error("Invalid result");
    for (let row = start; row <= stop; row++) {
      const key = keys.get(row);
      const value = actual[row - start]?.[0] ?? "";
      if (key) report.mapped++;
      if (value !== "") report.filled++;
      if (!key && value !== "") report.unexpected++;
      else if (key && value === "") report.missing++;
      else if (key && key !== value) report.changed++;
    }
  }
  return report;
}
function query(sql) {
  return JSON.parse(
    execFileSync("psql", ["-XAtq", "-w", "-v", "ON_ERROR_STOP=1"], {
      input: sql + ";\n",
      encoding: "utf8",
      timeout: 30000,
      stdio: ["pipe", "pipe", "pipe"],
    }),
  );
}
async function run() {
  const [flag, period] = process.argv.slice(2);
  if (
    flag !== "--owner-review" ||
    !/^20\d\d$/.test(period) ||
    !process.env.PGSERVICE ||
    process.env.INTEGRATION_MODE !== "google"
  )
    throw new Error();
  const google = googleClient({
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    refresh: process.env.GOOGLE_REFRESH_TOKEN,
    owner: process.env.GOOGLE_OWNER_EMAIL,
    root: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID,
  });
  const book = query(
    "select to_json(spreadsheet_id) from private.workbooks where workbook_period='" +
      period +
      "' and exists(select from private.integration_mode where mode='google')",
  );
  await google.owner();
  await google.check(book, workbookMime);
  const meta = await google.json(
    "sheets",
    book + "?fields=sheets(properties(title,gridProperties(rowCount)))",
  );
  for (const tab of Object.keys(columns)) {
    const grid = meta.sheets.find((s) => s.properties.title === tab)?.properties.gridProperties
      .rowCount;
    if (!grid) throw new Error();
    // period is four digits, tab comes only from the static machine schema and bounds are integers.
    const where =
      " from private.sheet_rows where workbook_period='" + period + "' and tab='" + tab + "'";
    const last = query("select coalesce(max(row_no),1)" + where);
    const summary = await compareKeys(
      Math.max(grid, last),
      async (start, stop) =>
        new Map(
          query(
            "select coalesce(json_agg(json_build_array(row_no,entity_key)),'[]'::json)" +
              where +
              " and row_no between " +
              start +
              " and " +
              stop,
          ),
        ),
      async (start, stop) => {
        if (start > grid) return [];
        await sleep(2000);
        const range = encodeURIComponent("'" + tab + "'!A" + start + ":A" + Math.min(stop, grid));
        const result = await google.json(
          "sheets",
          book + "/values/" + range + "?valueRenderOption=UNFORMATTED_VALUE",
        );
        return result.values ?? [];
      },
    );
    console.log(tab, summary);
    if (summary.missing || summary.changed || summary.unexpected) {
      process.exitCode = 2;
      const info = JSON.stringify({ period, tab, ...summary });
      query(
        "insert into public.audit_logs(action,entity_type,metadata) values('mirror.mismatch','register','" +
          info +
          "'::jsonb) returning id",
      );
    }
  }
}
if (import.meta.main)
  run().catch(() => {
    console.error(
      "Review stopped. Check owner access, database service, workbook and quota. No register cells were written.",
    );
    process.exitCode = 1;
  });
