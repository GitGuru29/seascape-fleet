import { Link, Route, Routes } from "react-router-dom";
import { AuthLayout } from "../layouts/AuthLayout";
import { WorkspaceLayout } from "../layouts/WorkspaceLayout";
import { Fleet } from "../features/fleet/Fleet";
import { Checklist } from "../features/templates/Checklist";

function Users() {
  return (
    <section className="reading">
      <h1>Users</h1>
      <p className="intro">Example positions at the demo depot</p>
      <div className="panel">
        <ul>
          {["Supervisor", "Junior executive", "Senior executive", "Administrator"].map((role) => (
            <li key={role}>
              {role} 01 <small>Sample only</small>
            </li>
          ))}
        </ul>
      </div>
      <p className="footnote">There are no active accounts or access controls in this demo.</p>
    </section>
  );
}

export function DemoApp() {
  return (
    <Routes>
      <Route path="/login" element={<AuthLayout />} />
      <Route element={<WorkspaceLayout workspace="supervisor" />}>
        <Route index element={<Fleet key="today" view="today" />} />
        <Route path="/supervisor" element={<Fleet key="today" view="today" />} />
        <Route path="/supervisor/history" element={<Fleet key="history" view="history" />} />
        <Route path="/supervisor/checklist" element={<Checklist />} />
      </Route>
      <Route element={<WorkspaceLayout workspace="executive" />}>
        <Route path="/executive" element={<Fleet key="overview" view="overview" />} />
        <Route path="/executive/inspections" element={<Fleet key="records" view="records" />} />
        <Route path="/executive/vehicles" element={<Fleet key="vehicles" view="directory" />} />
      </Route>
      <Route element={<WorkspaceLayout workspace="admin" />}>
        <Route path="/admin/fleet" element={<Fleet key="fleet" view="directory" />} />
        <Route path="/admin/users" element={<Users />} />
        <Route path="/admin/templates" element={<Checklist />} />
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
  );
}
