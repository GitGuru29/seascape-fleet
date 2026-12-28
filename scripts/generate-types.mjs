import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";

// Preserve the last usable types if the local stack is stopped or the CLI fails.
const result = execFileSync(
  "npx",
  ["--yes", "supabase@2.75.0", "gen", "types", "typescript", "--local", "--schema", "public"],
  { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
);
if (!result.includes("export type Database") || !result.includes("inspections:"))
  throw new Error("The local schema is missing. Run the local reset first.");
mkdirSync("src/types", { recursive: true });
const file = "src/types/database.generated.ts";
writeFileSync(file + ".tmp", result);
renameSync(file + ".tmp", file);
