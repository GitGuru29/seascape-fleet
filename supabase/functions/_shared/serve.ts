import { googleClient } from "./google.ts";
import { handler, type Operation } from "./handler.ts";
export function serve(operation: Operation) {
  const env = (key: string) => Deno.env.get(key) ?? "";
  Deno.serve(handler(operation, {
    mode: env("INTEGRATION_MODE"),
    workerSecret: operation === "sync-worker" ? env("SYNC_WORKER_SECRET") : "",
    ...(env("INTEGRATION_MODE") === "google" &&
        ["upload-evidence", "evidence-content", "sync-worker"].includes(
          operation,
        )
      ? {
        google: googleClient({
          owner: env("GOOGLE_OWNER_EMAIL"),
          root: env("GOOGLE_DRIVE_ROOT_FOLDER_ID"),
          clientId: env("GOOGLE_CLIENT_ID"),
          clientSecret: env("GOOGLE_CLIENT_SECRET"),
          refresh: env("GOOGLE_REFRESH_TOKEN"),
        }),
      }
      : {}),
    url: env("SUPABASE_URL"),
    service: env("SUPABASE_SERVICE_ROLE_KEY"),
    anon: env("SUPABASE_ANON_KEY"),
    origins: env("ALLOWED_ORIGINS").split(",").map((v) => v.trim()).filter(
      (v) => v !== "" && v !== "*" && v !== "null",
    ),
  }));
}
