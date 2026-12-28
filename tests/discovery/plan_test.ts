import demo from "../../docs/demo-road-v1.json" with { type: "json" };

const plan = await Deno.readTextFile("IMPLEMENTATION_PLAN.md");
const decisions = await Deno.readTextFile("docs/DECISIONS.md");

function equal(actual: unknown, expected: unknown, subject: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${subject} differs from the discovery baseline`);
  }
}

Deno.test("every discovery decision has an owner question and a status", () => {
  const ids = [...plan.matchAll(/^\| (A\d{2}) /gm)].map((match) => match[1]);
  equal(new Set(ids).size, 18, "Decision count");
  const rows = decisions.split("\n").filter((line) => /^\| A\d{2} /.test(line))
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
  equal(rows.map((row) => row[0]), ids, "Decision IDs");
  for (const [id, topic, proposal, question, status] of rows) {
    if (!topic || !proposal || !question.includes("?") || !status) {
      throw new Error(`Incomplete decision ${id}`);
    }
  }
});

Deno.test("demo permissions cannot imply approved policy or preselected answers", () => {
  equal(demo.demoOnly, true, "Demo boundary");
  equal(demo.productionApproved, false, "Company approval");
  equal(demo.heavyEquipmentEnabled, false, "Equipment availability");
  equal(demo.roadChecklist.version, 1, "Road version");
  equal(demo.roadChecklist.choices, ["OK", "Defect", "N/A"], "Answer choices");
  equal(demo.roadChecklist.defaultAnswer, null, "Default answer");
});

Deno.test("road v1 matches all 27 source rows in order, with the terminology flag separate", () => {
  const { items } = demo.roadChecklist;
  const source = [...plan.matchAll(/^\| (\w+\.\w+) \| ([^|]+) \| ([^|]+) \|$/gm)]
    .map(([, code, section, label]) => [code, section, label]);
  equal(source.length, 27, "Source row count");
  equal(new Set(items.map((item) => item.code)).size, 27, "Distinct item codes");
  equal(
    items.map((item) => {
      equal(item.labelSi, null, item.code + " unverified translation");
      if ("answer" in item || "defaultAnswer" in item) {
        throw new Error(`Preselected answer on ${item.code}`);
      }
      const note = item.reviewNote ? ` (${item.reviewNote.toLowerCase()})` : "";
      return [item.code, item.section, item.labelEn + note];
    }),
    source,
    "Checklist",
  );
  equal(
    items.filter((item) => item.reviewNote).map((item) => item.code),
    ["safe.grease_jack"],
    "Terminology review",
  );
});
