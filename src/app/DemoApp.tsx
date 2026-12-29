import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { sampleInspections, sampleStore } from "../features/inspections/demo";
import { Assigned, InspectionHistory, InspectionPage } from "../features/inspections/Pages";
import { Link, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Credentials } from "../features/auth/Credentials";
import { WorkspaceLayout } from "../layouts/WorkspaceLayout";
import { Fleet } from "../features/fleet/Fleet";
import { Checklist } from "../features/templates/Checklist";
import { AuditView } from "../features/reporting/Audit";
import { DefectsView } from "../features/reporting/Defects";
import { ExecutiveOverview } from "../features/reporting/Executive";
import { HealthView } from "../features/reporting/Health";
import { ReportsView } from "../features/reporting/Reports";
import { createReportingStore, sampleReporting } from "../features/reporting/demo";

import { useState } from "react";
import { DirectoryPanel } from "../features/administration/Directory";
import { sampleDirectory, changeDemo } from "../features/administration/demo";
import {
  pageSize,
  type Directory,
  type Entity,
  type Write,
} from "../features/administration/records";
function SignInWalkthrough() {
  const navigate = useNavigate();
  const [change, setChange] = useState(false);
  const [example] = useState(() => {
    const next = crypto.randomUUID();
    return {
      identifier: "supervisor@example.invalid",
      password: crypto.randomUUID(),
      next,
      repeat: next,
    };
  });
  const finish = () => navigate("/supervisor");
  return (
    <Credentials
      key={String(change)}
      example={example}
      change={change}
      submit={async () => {
        if (change) finish();
        else setChange(true);
      }}
      leave={finish}
    />
  );
}
function Manage({
  data,
  account,
  users = false,
  save,
}: {
  data: Directory;
  account: "admin" | "senior";
  users?: boolean;
  save: (data: Directory) => void;
}) {
  const [table, setTable] = useState<Entity>(users ? "profiles" : "vehicles");
  const [page, setPage] = useState(0);
  const actor = data.profiles.find(
    (p) => p.role === account && p.active && !p.must_change_password,
  );
  if (!actor)
    return (
      <section className="empty">
        <h1>No active {account} account</h1>
        <p>Reload to restore the original sample accounts.</p>
        <Link to="/admin/users">Back to Users</Link>
      </section>
    );
  const write: Write = async (body) => {
    save(changeDemo(data, actor, body));
    return {};
  };
  return (
    <DirectoryPanel
      key={table}
      actor={actor}
      data={data}
      demo
      table={table}
      page={page}
      hasNext={data[table].length > (page + 1) * pageSize}
      setPage={setPage}
      select={(t) => {
        setTable(t);
        setPage(0);
      }}
      write={write}
    />
  );
}

export function DemoApp() {
  const [data, save] = useState(sampleDirectory);
  const [store] = useState(() => sampleStore(data));
  const [reportingStore] = useState(() => createReportingStore(data));
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }),
  );
  const { pathname } = useLocation();
  const role = pathname.startsWith("/executive")
    ? "senior"
    : pathname.startsWith("/admin")
      ? "admin"
      : "supervisor";
  const { api, assigned, history } = sampleInspections(data, store, role);
  const reporting = sampleReporting(data, store.records, store.media, reportingStore, role);
  const submitted = history({ date: "", vehicle: "", page: 0 }).map((r) => ({
    ...(assigned.find((v) => v.vehicleId === r.vehicleId) ?? {
      kind: "box" as const,
      paint: "#0369a1",
      name: "Road vehicle",
    }),
    id: r.registration,
    site: r.site,
    status: "Submitted" as const,
    answered: r.template.items.length,
    inspectionId: r.id,
  }));
  return (
    <QueryClientProvider client={client}>
      <Routes>
        <Route path="/login" element={<SignInWalkthrough />} />
        <Route element={<WorkspaceLayout workspace="supervisor" />}>
          <Route index element={<Fleet key="today" view="today" assigned={assigned} />} />
          <Route
            path="/supervisor"
            element={<Fleet key="today" view="today" assigned={assigned} />}
          />
          <Route
            path="/supervisor/history"
            element={<InspectionHistory api={api} sample={history} />}
          />
          <Route path="/supervisor/inspections/new" element={<Assigned api={api} select />} />
          <Route path="/supervisor/inspections/:id" element={<InspectionPage api={api} />} />
          <Route path="/supervisor/checklist" element={<Checklist />} />
        </Route>
        <Route element={<WorkspaceLayout workspace="executive" />}>
          <Route
            path="/executive"
            element={<ExecutiveOverview reporting={reporting} submitted={submitted} />}
          />
          <Route
            path="/executive/inspections"
            element={<InspectionHistory api={api} sample={history} reporting={reporting} />}
          />
          <Route path="/executive/inspections/:id" element={<InspectionPage api={api} />} />
          <Route
            path="/executive/defects"
            element={<DefectsView reporting={reporting} inspections={api} />}
          />
          <Route path="/executive/reports" element={<ReportsView reporting={reporting} />} />
          <Route path="/executive/integrations" element={<HealthView reporting={reporting} />} />
          <Route
            path="/executive/vehicles"
            element={<Manage key="exec" data={data} save={save} account="senior" />}
          />
        </Route>
        <Route element={<WorkspaceLayout workspace="admin" />}>
          <Route
            path="/admin/fleet"
            element={<Manage key="admin" data={data} save={save} account="admin" />}
          />
          <Route
            path="/admin/users"
            element={<Manage key="accounts" data={data} save={save} account="admin" users />}
          />
          <Route
            path="/admin/inspections"
            element={<InspectionHistory api={api} sample={history} reporting={reporting} />}
          />
          <Route path="/admin/inspections/:id" element={<InspectionPage api={api} />} />
          <Route path="/admin/templates" element={<Checklist />} />
          <Route path="/admin/integrations" element={<HealthView reporting={reporting} />} />
          <Route path="/admin/audit" element={<AuditView reporting={reporting} />} />
        </Route>
        <Route
          path="*"
          element={
            <main className="empty">
              <h1>Page unavailable</h1>
              <Link to="/supervisor">Back to today's fleet</Link>
            </main>
          }
        />
      </Routes>
    </QueryClientProvider>
  );
}
