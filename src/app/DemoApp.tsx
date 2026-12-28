import { Link, Route, Routes, useNavigate } from "react-router-dom";
import { Credentials } from "../features/auth/Credentials";
import { WorkspaceLayout } from "../layouts/WorkspaceLayout";
import { Fleet } from "../features/fleet/Fleet";
import { Checklist } from "../features/templates/Checklist";

import { useState } from "react";
import { DirectoryPanel } from "../features/administration/Directory";
import { sampleDirectory, changeDemo, supervisorFleet } from "../features/administration/demo";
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
      email: "supervisor@example.invalid",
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
  const assigned = supervisorFleet(data);
  return (
    <Routes>
      <Route path="/login" element={<SignInWalkthrough />} />
      <Route element={<WorkspaceLayout workspace="supervisor" />}>
        <Route index element={<Fleet key="today" view="today" assigned={assigned} />} />
        <Route
          path="/supervisor"
          element={<Fleet key="today" view="today" assigned={assigned} />}
        />
        <Route path="/supervisor/history" element={<Fleet key="history" view="history" />} />
        <Route path="/supervisor/checklist" element={<Checklist />} />
      </Route>
      <Route element={<WorkspaceLayout workspace="executive" />}>
        <Route path="/executive" element={<Fleet key="overview" view="overview" />} />
        <Route path="/executive/inspections" element={<Fleet key="records" view="records" />} />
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
