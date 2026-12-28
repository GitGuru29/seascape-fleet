import { handler, type Operation } from "./handler.ts";
export function serve(operation: Operation) {
  const env = (key: string) => Deno.env.get(key) ?? "";
  Deno.serve(handler(operation, {
    url: env("SUPABASE_URL"),
    service: env("SUPABASE_SERVICE_ROLE_KEY"),
    anon: env("SUPABASE_ANON_KEY"),
    origins: env("ALLOWED_ORIGINS").split(",").map((v) => v.trim()).filter(
      (v) => v !== "" && v !== "*" && v !== "null",
    ),
  }));
}
