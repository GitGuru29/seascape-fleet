import {
  ClipboardList,
  History,
  LayoutGrid,
  Truck,
  Layers3,
  UsersRound,
  ListChecks,
} from "lucide-react";

export const layouts = {
  supervisor: {
    label: "Supervisor",
    links: [
      { path: "/supervisor", name: "Today's fleet", icon: LayoutGrid },
      { path: "/supervisor/history", name: "History", icon: History },
      { path: "/supervisor/checklist", name: "Road checklist", icon: ClipboardList },
    ],
  },
  executive: {
    label: "Executive",
    links: [
      { path: "/executive", name: "Overview", icon: LayoutGrid },
      { path: "/executive/inspections", name: "Inspections", icon: ListChecks },
      { path: "/executive/vehicles", name: "Vehicles", icon: Truck },
    ],
  },
  admin: {
    label: "Administrator",
    links: [
      { path: "/admin/fleet", name: "Fleet", icon: Truck },
      { path: "/admin/users", name: "Users", icon: UsersRound },
      { path: "/admin/inspections", name: "Inspections", icon: ClipboardList },
      { path: "/admin/templates", name: "Templates", icon: Layers3 },
    ],
  },
} as const;
export type Workspace = keyof typeof layouts;
