import assert from "node:assert/strict";
import test from "node:test";
import { filterFleet, vehicles } from "../../src/features/fleet/demo.ts";
import { colomboDay, dayLabel } from "../../src/lib/dates.ts";

test("display calendar changes at midnight in Colombo, including year-end", () => {
  const before = new Date("2026-12-31T18:29:59.999Z");
  const after = new Date("2026-12-31T18:30:00.000Z");
  assert.equal(colomboDay(before), "2026-12-31");
  assert.equal(colomboDay(after), "2027-01-01");
  assert.equal(dayLabel(after), "Friday, 1 January 2027");
});

test("vehicle search trims text and matches labels and identifiers", () => {
  assert.equal(filterFleet(vehicles, "All vehicles", " deMo-003 ")[0]?.name, "Tanker truck");
  assert.equal(filterFleet(vehicles, "All vehicles", "   ").length, vehicles.length);
  assert.equal(filterFleet(vehicles, "Not started", "VAN").length, 1);
  assert.deepEqual(filterFleet(vehicles, "Submitted", "DEMO-001"), []);
  assert.deepEqual(filterFleet(vehicles, "All vehicles", "nothing"), []);
});

test("the status tabs partition synthetic records without modifying their order", () => {
  const snapshot = structuredClone(vehicles);
  const rows = ["In progress", "Not started", "Submitted"] as const;
  const results = rows.flatMap((status) => filterFleet(vehicles, status, ""));
  assert.equal(new Set(results.map((v) => v.id)).size, vehicles.length);
  assert.equal(results.length, vehicles.length);
  assert.deepEqual(vehicles, snapshot);
});
