import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

// Test setup only. The service role stays in this local process. Never read a linked project.
const endpoint = "http://127.0.0.1:54321";
export function localStack() {
  let status;
  try {
    status = JSON.parse(
      execFileSync("npx", ["--yes", "supabase@2.75.0", "status", "-o", "json"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
  } catch {
    throw new Error("Cannot read local Supabase status. Verify the CLI and Docker stack.");
  }
  if (status.API_URL !== endpoint || !status.ANON_KEY || !status.SERVICE_ROLE_KEY)
    throw new Error("Expected the disposable Seascape stack on loopback.");
  async function request(path, { body, method, token, setup = false } = {}) {
    const key = setup ? status.SERVICE_ROLE_KEY : status.ANON_KEY;
    const response = await fetch(endpoint + path, {
      method: method ?? (body ? "POST" : "GET"),
      redirect: "error",
      signal: AbortSignal.timeout(30000),
      headers: {
        apikey: key,
        Authorization: "Bearer " + (token ?? key),
        ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        Prefer: "return=minimal",
      },
      ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
    });
    const type = response.headers.get("content-type") ?? "";
    const data = type.startsWith("image/")
      ? await response.blob()
      : type.startsWith("text/csv")
        ? await response.text()
        : await response.json().catch(() => null);
    return { status: response.status, data, headers: response.headers };
  }
  async function firstAdmin(email, password, employeeCode = null) {
    const auth = await request("/auth/v1/admin/users", {
      setup: true,
      body: { email, password, email_confirm: true },
    });
    if (auth.status !== 200 && auth.status !== 201)
      throw new Error("Local Auth creation failed. Check the disposable stack.");
    const userId = auth.data.id;
    const profile = await request("/rest/v1/profiles", {
      setup: true,
      body: {
        id: userId,
        display_name: "Local test administrator",
        ...(employeeCode ? { employee_code: employeeCode } : {}),
        role: "admin",
        must_change_password: true,
      },
    });
    if (profile.status !== 201) {
      await request("/auth/v1/admin/users/" + userId, {
        setup: true,
        method: "PUT",
        body: { ban_duration: "876000h" },
      });
      throw new Error("Local profile was unavailable. Check migrations and reset disposable data.");
    }
    return userId;
  }
  function configureBrowser() {
    if (existsSync(".env.local")) return;
    const payload = JSON.parse(
      Buffer.from(status.ANON_KEY.split(".")[1], "base64url").toString("utf8"),
    );
    if (payload.role !== "anon" || status.ANON_KEY.includes("\n"))
      throw new Error("Expected a local anon key.");
    writeFileSync(
      ".env.local",
      [
        "VITE_SUPABASE_URL=" + endpoint,
        "VITE_SUPABASE_PUBLISHABLE_KEY=" + status.ANON_KEY,
        "",
      ].join("\n"),
      { flag: "wx", mode: 0o600 },
    );
  }
  return { request, firstAdmin, configureBrowser };
}

if (import.meta.main) {
  const email = "admin-" + randomUUID().slice(0, 8) + "@example.invalid";
  const code = "ADM-" + randomUUID().slice(0, 6).toUpperCase();
  const password = readFileSync(0, "utf8").replace(/\r?\n$/, "");
  if (password.length < 12 || Buffer.byteLength(password) > 72)
    throw new Error("Use at least 12 characters and at most 72 bytes.");
  const stack = localStack();
  stack.configureBrowser();
  await stack.firstAdmin(email, password, code);
  console.log(
    "Local administrator created for " +
      email +
      " (Employee ID: " +
      code +
      "). Change your temporary password at sign-in.",
  );
}
