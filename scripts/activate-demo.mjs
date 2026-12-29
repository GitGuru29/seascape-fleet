import { execFileSync } from "node:child_process";
import { localStack } from "./local-fixture.mjs";

// Explicit opt-in. Require a running loopback stack and the project's own local Docker container.
localStack();
const host = execFileSync(
  "docker",
  ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
  { encoding: "utf8" },
).trim();
if (!host.startsWith("unix:///")) throw new Error("Local Docker socket required.");
execFileSync(
  "docker",
  [
    "--host",
    host,
    "exec",
    "-i",
    "supabase_db_seascape-fleet",
    "psql",
    "-X",
    "-U",
    "postgres",
    "-d",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
  ],
  {
    input:
      "begin; select private.install_road_demo(); select private.install_equipment_demos(); insert into private.integration_mode values ('mock') on conflict(mode) do nothing; commit;\n",
    stdio: ["pipe", "ignore", "inherit"],
  },
);
console.log("Provisional road, forklift and loader checklists enabled in the local database.");
