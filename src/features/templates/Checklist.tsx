import { useState } from "react";
import { ChevronDown } from "lucide-react";
import roadDemo from "../../../docs/demo-road-v1.json";
import forkliftDemo from "../../../docs/demo-forklift-v1.json";
import loaderDemo from "../../../docs/demo-loader-v1.json";

type TemplateTab = "road" | "forklift" | "loader";
type SpecItem = {
  code: string;
  section: string;
  labelEn: string;
  labelSi?: string | null;
  reviewNote?: string;
};
const specs: Record<
  TemplateTab,
  {
    tab: string;
    heading: string;
    version: number;
    choices: string[];
    items: SpecItem[];
    note: string;
  }
> = {
  road: {
    tab: "Road (27)",
    heading: "Road checklist",
    version: roadDemo.roadChecklist.version,
    choices: roadDemo.roadChecklist.choices,
    items: roadDemo.roadChecklist.items,
    note: "Read-only preview. The proposed choices are OK / Defect / N/A. Company wording and Sinhala labels are pending review.",
  },
  forklift: {
    tab: "Forklift (31)",
    heading: "Forklift checklist",
    version: forkliftDemo.checklist.version,
    choices: forkliftDemo.checklist.choices,
    items: forkliftDemo.checklist.items,
    note: "Read-only provisional preview. Choices are Good / Bad / N/A with Day/Night shift, hour meter, diesel gauge and optional technician name. Pending company sign-off.",
  },
  loader: {
    tab: "Loader (14)",
    heading: "Loader / Excavator checklist",
    version: loaderDemo.checklist.version,
    choices: loaderDemo.checklist.choices,
    items: loaderDemo.checklist.items,
    note: "Read-only provisional preview. Choices are Yes (Y) / No (N) / N/A. Note item #9 (unusual noises) treats Yes as a defect. Pending company sign-off.",
  },
};

export function Checklist() {
  const [selected, setSelected] = useState<TemplateTab>("road");
  const current = specs[selected];
  const sections = Array.from(new Set(current.items.map((item) => item.section)));
  return (
    <section className="reading">
      <h1>{current.heading}</h1>
      <div className="fleet-tabs" role="tablist" aria-label="Checklist templates">
        {(Object.keys(specs) as TemplateTab[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={selected === key}
            onClick={() => setSelected(key)}
          >
            {specs[key].tab}
          </button>
        ))}
      </div>
      <p className="intro">
        Provisional version {current.version} · {current.items.length} items · {sections.length}{" "}
        sections · Trailers awaiting blank form
      </p>
      <p className="notice">{current.note}</p>
      {sections.map((section, index) => {
        const entries = current.items.filter((i) => i.section === section);
        return (
          <details key={selected + "-" + section} open={index === 0}>
            <summary>
              {section} <span>{entries.length} items</span> <ChevronDown aria-hidden size={18} />
            </summary>
            <ul>
              {entries.map((item) => (
                <li key={item.code}>
                  {item.labelEn}
                  {item.labelSi && <small lang="si"> · {item.labelSi}</small>}
                  {item.reviewNote && <small>{item.reviewNote}</small>}
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </section>
  );
}
