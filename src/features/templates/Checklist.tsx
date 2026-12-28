import { ChevronDown } from "lucide-react";
import demo from "../../../docs/demo-road-v1.json";

const { items, choices, version } = demo.roadChecklist;
const sections = Array.from(new Set(items.map((item) => item.section)));
export function Checklist() {
  return (
    <section className="reading">
      <h1>Road checklist</h1>
      <p className="intro">
        Provisional version {version} · {items.length} items · {sections.length} sections
      </p>
      <p className="notice">
        Read-only preview. The proposed choices are {choices.join(" / ")}. Company wording and
        Sinhala labels are pending review.
      </p>
      {sections.map((section, index) => {
        const entries = items.filter((i) => i.section === section);
        return (
          <details key={section} open={index === 0}>
            <summary>
              {section} <span>{entries.length} items</span> <ChevronDown aria-hidden size={18} />
            </summary>
            <ul>
              {entries.map((item) => (
                <li key={item.code}>
                  {item.labelEn}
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
