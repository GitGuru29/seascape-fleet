export const statuses = ["Not started", "In progress", "Submitted"] as const;
export type Status = (typeof statuses)[number];
export type Kind = "container" | "box" | "tanker" | "flatbed" | "reefer" | "van";
export type Vehicle = {
  id: string;
  kind: Kind;
  name: string;
  paint: string;
  site?: string;
  vehicleId?: string;
  inspectionId?: string;
  answered: number;
  status: Status;
};

// Illustration and navigation fixtures only. They have no Auth or database IDs.
export const vehicles: readonly Vehicle[] = [
  {
    id: "DEMO-001",
    kind: "container",
    name: "Container truck",
    paint: "#1263ad",
    answered: 12,
    status: "In progress",
  },
  {
    id: "DEMO-002",
    kind: "box",
    name: "Box truck",
    paint: "#c4482a",
    answered: 0,
    status: "Not started",
  },
  {
    id: "DEMO-003",
    kind: "tanker",
    name: "Tanker truck",
    paint: "#087875",
    answered: 0,
    status: "Not started",
  },
  {
    id: "DEMO-004",
    kind: "van",
    name: "Cargo van",
    paint: "#426289",
    answered: 0,
    status: "Not started",
  },
  {
    id: "DEMO-005",
    kind: "flatbed",
    name: "Flatbed truck",
    paint: "#e49a17",
    answered: 27,
    status: "Submitted",
  },
  {
    id: "DEMO-006",
    kind: "reefer",
    name: "Refrigerated truck",
    paint: "#245991",
    answered: 27,
    status: "Submitted",
  },
];

export const filters = ["All vehicles", ...statuses] as const;
export type Filter = (typeof filters)[number];

export function filterFleet(rows: readonly Vehicle[], status: Filter, query: string) {
  const search = query.toLowerCase().trim();
  return rows.filter(
    (v) =>
      (status === "All vehicles" || v.status === status) &&
      (v.id.toLowerCase().includes(search) || v.name.toLowerCase().includes(search)),
  );
}
