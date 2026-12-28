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
    "/executive/vehicles": "Vehicles",
    "/executive/inspections": "Submitted inspections",
    "/admin/users": "Users",
    "/admin/fleet": "Vehicles",
    "/admin/templates": "Road checklist",
  };
  for (const [path, title] of Object.entries(routes)) {
    const html = render(path);
    assert.ok(html.includes(title + "</h1>"), path);
    assert.match(html, /Local demo/);
    assert.doesNotMatch(html, /type="password"|<form\b/);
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
  assert.doesNotMatch(html, /<input|<textarea/);
});

test("login and unknown paths never render sample data or accept credentials", () => {
  assert.match(render("/login"), /Sign-in is unavailable/);
  assert.match(render("/unknown"), /Page unavailable/);
  for (const path of ["/login", "/unknown"]) assert.doesNotMatch(render(path), /DEMO-00|<input/);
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
