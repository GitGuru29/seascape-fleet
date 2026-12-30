import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { z } from "zod";
import { answerStyle, meterType } from "../inspections/model";

export const liveTemplate = z.object({
  id: z.uuid(),
  code: z.string(),
  version: z.int().positive(),
  category: z.string(),
  title: z.string(),
  answer_style: answerStyle,
  meter_type: meterType,
  published_at: z.string().nullable(),
  demo_only: z.boolean(),
});
export const liveTemplateItem = z.object({
  id: z.uuid(),
  item_code: z.string(),
  section: z.string(),
  label_en: z.string(),
  label_si: z.string().nullable(),
  invert_polarity: z.boolean(),
  review_note: z.string().nullable(),
  sort_order: z.int(),
});
export type LiveTemplate = z.infer<typeof liveTemplate>;
export type LiveTemplateItem = z.infer<typeof liveTemplateItem>;
export type TemplatesReader = {
  list: () => Promise<LiveTemplate[]>;
  items: (templateId: string) => Promise<LiveTemplateItem[]>;
};

const styleSummary: Record<LiveTemplate["answer_style"], string> = {
  ok_defect_na: "OK / Defect / N/A",
  good_bad_na: "Good / Bad / N/A",
  yes_no_na: "Yes (Y) / No (N) / N/A",
};
const meterSummary: Record<LiveTemplate["meter_type"], string> = {
  km: "Odometer (km)",
  hours: "Hour meter (hrs)",
  none: "No meter reading",
};

export function LiveTemplates({ reader }: { reader: TemplatesReader }) {
  const templates = useQuery({
    queryKey: ["templates", "list"],
    queryFn: reader.list,
    retry: false,
  });
  const [selectedId, setSelectedId] = useState("");
  const list = templates.data ?? [];
  const current = list.find((t) => t.id === selectedId) ?? list[0] ?? null;
  const itemsQuery = useQuery({
    queryKey: ["templates", "items", current?.id ?? ""],
    queryFn: () => reader.items(current!.id),
    enabled: !!current,
    retry: false,
  });

  if (templates.isError) {
    return (
      <section className="reading">
        <h1>Checklists</h1>
        <p role="alert" className="problem">
          Could not load checklists.{" "}
          <button type="button" onClick={() => templates.refetch()}>
            Retry
          </button>
        </p>
      </section>
    );
  }
  if (!templates.data) {
    return (
      <section className="reading">
        <h1>Checklists</h1>
        <output>Loading checklists…</output>
      </section>
    );
  }
  if (!current) {
    return (
      <section className="reading">
        <h1>Checklists</h1>
        <p className="intro">
          No checklists are currently active for this database. Trailers and unapproved equipment
          stay blocked until verified forms are published.
        </p>
      </section>
    );
  }

  const items = itemsQuery.data ?? [];
  const sections = Array.from(new Set(items.map((item) => item.section)));

  return (
    <section className="reading">
      <h1>{current.title}</h1>
      <div className="fleet-tabs" role="tablist" aria-label="Active checklists">
        {list.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            role="tab"
            aria-selected={current.id === tpl.id}
            onClick={() => setSelectedId(tpl.id)}
          >
            {tpl.category.charAt(0).toUpperCase() + tpl.category.slice(1)} v{tpl.version}
          </button>
        ))}
      </div>
      <p className="intro">
        {current.demo_only ? "Provisional" : current.published_at ? "Published" : "Draft"} version{" "}
        {current.version} · {items.length} items · {sections.length} sections ·{" "}
        {meterSummary[current.meter_type]}
      </p>
      <p className="notice">
        Read-only view of the active checklist. Choices: {styleSummary[current.answer_style]}.
        {current.demo_only ? " Pending company sign-off for production." : ""}
      </p>
      {itemsQuery.isError ? (
        <p role="alert" className="problem">
          Could not load checklist items.{" "}
          <button type="button" onClick={() => itemsQuery.refetch()}>
            Retry
          </button>
        </p>
      ) : !itemsQuery.data ? (
        <output>Loading items…</output>
      ) : (
        sections.map((section, index) => {
          const entries = items.filter((i) => i.section === section);
          return (
            <details key={current.id + "-" + section} open={index === 0}>
              <summary>
                {section} <span>{entries.length} items</span> <ChevronDown aria-hidden size={18} />
              </summary>
              <ul>
                {entries.map((item) => (
                  <li key={item.id}>
                    {item.label_en}
                    {item.label_si && <small lang="si"> · {item.label_si}</small>}
                    {(item.review_note || item.invert_polarity) && (
                      <small>{item.review_note ?? "Defect if Yes"}</small>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          );
        })
      )}
    </section>
  );
}
