import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import { build } from "vite";

await build({
  build: { ssr: "src/app/DemoApp.tsx", outDir: "test-results/render" },
  logLevel: "error",
});
const { DemoApp } = await import("../../test-results/render/DemoApp.js");
function render(location) {
  return renderToStaticMarkup(createElement(StaticRouter, { location }, createElement(DemoApp)));
}

test("the preview routes render their own workspace with explicit demo labeling", () => {
  const routes = {
    "/": "Today&#x27;s fleet",
    "/supervisor": "Today&#x27;s fleet",
    "/supervisor/history": "Inspection history",
    "/supervisor/checklist": "Road checklist",
    "/executive": "Fleet overview",
    "/executive/vehicles": "Fleet directory",
    "/executive/inspections": "Submitted inspections",
    "/executive/defects": "Defects",
    "/executive/reports": "Reports",
    "/executive/integrations": "Integration health",
    "/admin/users": "Users",
    "/admin/fleet": "Fleet management",
    "/admin/templates": "Road checklist",
    "/admin/integrations": "Integration health",
    "/admin/audit": "Audit log",
  };
  for (const [path, title] of Object.entries(routes)) {
    const html = render(path);
    assert.ok(html.includes(title + "</h1>"), path);
    assert.match(html, /Local demo/);
    assert.doesNotMatch(html, /type="password"/);
  }
});

test("lists separate submitted records from the other samples", () => {
  for (const route of ["/supervisor/history", "/executive", "/executive/inspections"]) {
    const html = render(route);
    assert.match(html, /DEMO-005/);
    assert.doesNotMatch(html, /DEMO-00[1-4]/);
  }
  assert.equal(render("/supervisor").match(/class="vehicle-art"/g)?.length, 6);
});

test("checklist preview keeps six groups and 27 read-only labels", () => {
  const html = render("/supervisor/checklist");
  assert.equal(html.match(/<details\b/g)?.length, 6);
  assert.equal(html.match(/<li>/g)?.length, 27);
  assert.match(html, /Grease Jack<small>Verify terminology/);
  assert.match(html, /Forklift \(31\)/);
  assert.match(html, /Loader \(14\)/);
  assert.doesNotMatch(html, /<input|<textarea/);
});

test("sign-in walkthrough locks sample fields and missing paths reveal no data", () => {
  const preview = render("/login");
  assert.match(preview, /Local walkthrough/);
  assert.equal(preview.match(/readOnly/gi)?.length, 2);
  assert.doesNotMatch(preview, /DEMO-00/);
  assert.match(render("/unknown"), /Page unavailable/);
  assert.doesNotMatch(render("/unknown"), /DEMO-00|<input/);
});

test("default production bundle excludes operational templates, demo records and secrets", async () => {
  const result = await build({ build: { write: false }, mode: "production", logLevel: "error" });
  const scripts = result.output
    .filter((f) => f.type === "chunk")
    .map((f) => f.code)
    .join("\n");
  assert.match(scripts, /Sign-in is unavailable/);
  assert.doesNotMatch(
    scripts,
    /DEMO-00|Grease Jack|Preview workspace|GOOGLE_REFRESH_TOKEN|SERVICE_ROLE_KEY|sb_secret_/,
  );
});

test("configured production bundle unlocks Auth, rewrites dist/_headers CSP, and excludes demo data", async () => {
  const { readFileSync } = await import("node:fs");
  const prevUrl = process.env.VITE_SUPABASE_URL;
  const prevKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  process.env.VITE_SUPABASE_URL = "https://synthetic-test.supabase.co";
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_synthetic_test";
  try {
    const outDir = "test-results/prod-unlocked";
    const result = await build({
      mode: "production",
      logLevel: "error",
      build: { outDir, emptyOutDir: true },
    });
    const scripts = result.output
      .filter((f) => f.type === "chunk")
      .map((f) => f.code)
      .join("\n");
    assert.match(scripts, /synthetic-test\.supabase\.co/);
    assert.match(scripts, /Email or Employee ID/);
    assert.doesNotMatch(
      scripts,
      /DEMO-00|Grease Jack|Preview workspace|GOOGLE_REFRESH_TOKEN|SERVICE_ROLE_KEY|sb_secret_/,
    );
    const headers = readFileSync(outDir + "/_headers", "utf8");
    const headerValues = headers
      .split("\n")
      .filter((line) => line.startsWith("  "))
      .join("\n");
    assert.ok(headers.includes("connect-src 'self' https://synthetic-test.supabase.co;"));
    assert.doesNotMatch(headerValues, /\*|unsafe-inline|unsafe-eval/);
  } finally {
    if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    else process.env.VITE_SUPABASE_PUBLISHABLE_KEY = prevKey;
  }
});

test("admin preview is editable while the executive workspace is read-only for fleet and accounts", () => {
  const admin = render("/admin/users");
  assert.match(admin, /Add <!-- -->account|Add account/);
  assert.match(admin, /Disable Supervisor 02/);
  assert.doesNotMatch(admin, /Disable Administrator 01/);
  const adminFleet = render("/admin/fleet");
  assert.match(adminFleet, /Add <!-- -->vehicle|Add vehicle/);
  const senior = render("/executive/vehicles");
  assert.doesNotMatch(senior, /Add <!-- -->vehicle|Add vehicle/);
  assert.match(senior, /View only/);
  assert.doesNotMatch(senior, /\/admin\/users/);
});

test("real sign-in and first-password screens have labeled fields without preview switching or signup", async () => {
  await build({
    build: { ssr: "src/features/auth/Credentials.tsx", outDir: "test-results/pilot" },
    logLevel: "error",
  });
  const { Credentials } = await import("../../test-results/pilot/Credentials.js");
  const login = renderToStaticMarkup(createElement(Credentials, { submit: async () => {} }));
  const change = renderToStaticMarkup(
    createElement(Credentials, { submit: async () => {}, change: true }),
  );
  assert.match(login, /Email or Employee ID/);
  assert.match(login, /type="text"/);
  assert.match(login, /autoComplete="username"/);
  assert.match(login, /type="password"/);
  assert.doesNotMatch(login, /Preview workspace|sign up|register|DEMO-/i);
  assert.match(change, /Temporary password/);
  assert.equal(change.match(/type="password"/g)?.length, 3);
});

test("Pilot starts in restoring state on deep routes instead of immediately redirecting to login", async () => {
  await build({
    build: { ssr: "src/features/auth/Pilot.tsx", outDir: "test-results/pilot-shell" },
    logLevel: "error",
  });
  const { Pilot } = await import("../../test-results/pilot-shell/Pilot.js");
  const auth = {
    login: async () => ({ userId: "00000000-0000-4000-8000-000000000001", token: "tok" }),
    session: async () => ({ userId: "00000000-0000-4000-8000-000000000001", token: "tok" }),
    signOut: async () => {},
    onExpiry: () => () => {},
  };
  const html = renderToStaticMarkup(
    createElement(
      StaticRouter,
      { location: "/executive/reports" },
      createElement(Pilot, {
        auth,
        config: { url: "http://127.0.0.1:54321", key: "sb_publishable_example" },
      }),
    ),
  );
  assert.match(html, /Restoring session…/);
  assert.doesNotMatch(html, /Sign in/);
});

test("LiveTemplates renders database-backed checklists safely with zero demo fixtures", async () => {
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  await build({
    build: { ssr: "src/features/templates/LiveTemplates.tsx", outDir: "test-results/live-tpl" },
    logLevel: "error",
  });
  const { LiveTemplates } = await import("../../test-results/live-tpl/LiveTemplates.js");
  const client = new QueryClient();
  const tplId = "10000000-0000-4000-8000-000000000099";
  client.setQueryData(
    ["templates", "list"],
    [
      {
        id: tplId,
        code: "live-loader",
        version: 2,
        category: "loader",
        title: "Approved loader checklist",
        answer_style: "yes_no_na",
        meter_type: "hours",
        published_at: "2026-12-29T00:00:00Z",
        demo_only: false,
      },
    ],
  );
  client.setQueryData(
    ["templates", "items", tplId],
    [
      {
        id: "20000000-0000-4000-8000-000000000099",
        item_code: "eq.noise",
        section: "Safety",
        label_en: "Unusual noises?",
        label_si: "අමුතු ශබ්ද",
        invert_polarity: true,
        review_note: null,
        sort_order: 1,
      },
    ],
  );
  try {
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(LiveTemplates, {
          reader: { list: async () => [], items: async () => [] },
        }),
      ),
    );
    assert.match(html, /Approved loader checklist/);
    assert.match(html, /Published version 2/);
    assert.match(html, /Yes \(Y\) \/ No \(N\) \/ N\/A/);
    assert.match(html, /Defect if Yes/);
    assert.doesNotMatch(html, /<input|<textarea|DEMO-00/);
  } finally {
    client.clear();
  }
});

test("inspection form renders blank radio groups, section navigation and driver fields", async () => {
  const { createMemoryRouter, RouterProvider } = await import("react-router-dom");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { sampleDirectory } = await import("../../src/features/administration/demo.ts");
  const { sampleInspections, sampleStore } = await import("../../src/features/inspections/demo.ts");
  const data = sampleDirectory();
  const { api } = sampleInspections(data, sampleStore(data), "supervisor");
  const row = (await api.today(0)).find((r) => !r.inspectionId);
  const record = await api.detail(await api.create(row.id, crypto.randomUUID()));
  await build({
    build: { ssr: "src/features/inspections/Editor.tsx", outDir: "test-results/editor" },
    logLevel: "error",
  });
  const { Editor } = await import("../../test-results/editor/Editor.js");
  const router = createMemoryRouter([
    { path: "/", element: createElement(Editor, { api, record, reload: () => {} }) },
  ]);
  const client = new QueryClient();
  try {
    const html = renderToStaticMarkup(
      createElement(QueryClientProvider, { client }, createElement(RouterProvider, { router })),
    );
    assert.match(html, /0 of 27 answered/);
    assert.equal(html.match(/type="radio"/g)?.length, 12);
    assert.doesNotMatch(html, / checked=/);
    assert.equal(html.match(/type="file"/g)?.length, 2);
    assert.match(html, /Use sample image/);
    assert.equal(html.match(/class="section-name"/g)?.length, 6);
    assert.match(html, /Save draft/);
    assert.match(html, /Next section/);
    assert.match(html, /id="driver"/);
    assert.match(html, /id="odometer"/);
  } finally {
    router.dispose();
    client.clear();
  }
});
