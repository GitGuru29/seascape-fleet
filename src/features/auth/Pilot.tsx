import { InspectionPage, InspectionHistory, Assigned } from "../inspections/Pages";
import { useState, useCallback, useMemo, useEffect } from "react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { LogOut, Users, Truck } from "lucide-react";
import { Brand } from "../../components/Brand";
import { DirectoryPanel } from "../administration/Directory";
import { roleNames, type Profile, type Entity, type Write } from "../administration/records";
import { apiFor, type Api } from "./api";
import type { Provider } from "./provider";

import { Credentials } from "./Credentials";
function Records({ api, actor, users }: { api: Api; actor: Profile; users: boolean }) {
  const [table, setTable] = useState<Entity>(users ? "profiles" : "vehicles");
  const [page, setPage] = useState(0);
  const [options, setOptions] = useState(1);
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ["records", actor.id, actor.version, table, page, options],
    queryFn: () => api.read(actor, table, page, options),
  });
  if (query.isError)
    return (
      <div role="alert">
        Records unavailable.{" "}
        <button className="primary" onClick={() => query.refetch()}>
          Retry
        </button>
      </div>
    );
  if (!query.data) return <output>Loading records…</output>;
  const write: Write = async (change) => {
    try {
      return await api.write(change);
    } finally {
      void cache.invalidateQueries({ queryKey: ["records"] });
    }
  };
  return (
    <>
      {query.data.moreOptions && (
        <button className="more-options" onClick={() => setOptions((n) => n + 1)}>
          More lookup records available. Load the next 99.
        </button>
      )}
      <DirectoryPanel
        key={table}
        actor={actor}
        data={query.data.data}
        table={table}
        write={write}
        demo={false}
        hasNext={query.data.hasNext}
        page={page}
        setPage={setPage}
        select={(t) => {
          setTable(t);
          setPage(0);
          setOptions(1);
        }}
      />
    </>
  );
}
function Protected({ api, leave }: { api: Api; leave: (notice?: string) => void }) {
  const { pathname } = useLocation();
  const query = useQuery({
    queryKey: ["me"],
    queryFn: api.getProfile,
    refetchInterval: 30000,
    refetchOnWindowFocus: "always",
  });
  if (query.isError)
    return (
      <main className="empty">
        <p role="alert">Cannot verify access.</p>
        <button onClick={() => leave()}>Sign out</button>
      </main>
    );
  if (!query.data)
    return (
      <main className="empty">
        <output>Verifying account…</output>
      </main>
    );
  const actor = query.data;
  if (actor.must_change_password)
    return pathname === "/change-password" ? (
      <Credentials
        change
        leave={() => leave()}
        submit={async (fields) => {
          await api.changePassword(fields.password, fields.next);
          leave("Password changed. Sign in again.");
        }}
      />
    ) : (
      <Navigate to="/change-password" replace />
    );
  const path =
    actor.role === "admin"
      ? "/admin/fleet"
      : actor.role === "supervisor"
        ? "/supervisor"
        : "/executive/vehicles";
  const users = actor.role === "admin" && pathname === "/admin/users";
  const apiInspections = api.inspections(actor.role);
  const supervisor = actor.role === "supervisor";
  const base = supervisor ? "/supervisor" : actor.role === "admin" ? "/admin" : "/executive";
  const history = base + (supervisor ? "/history" : "/inspections");
  return (
    <div className="pilot">
      <header>
        <Link aria-label="Seascape home" to={path}>
          <Brand />
        </Link>
        <span>
          {actor.display_name} · {roleNames[actor.role]}
        </span>
        <button onClick={() => leave()}>
          <LogOut size={17} />
          Sign out
        </button>
      </header>
      <main>
        <nav aria-label="Workspace">
          <NavLink end to={path}>
            <Truck size={18} /> {supervisor ? "Today's fleet" : "Fleet"}
          </NavLink>
          {actor.role === "admin" && (
            <NavLink to="/admin/users">
              <Users size={18} /> Users
            </NavLink>
          )}
          <NavLink to={history}>History</NavLink>
        </nav>
        <Routes>
          <Route
            path={path}
            element={
              supervisor ? (
                <Assigned api={apiInspections} />
              ) : (
                <Records key={pathname + actor.version} api={api} actor={actor} users={false} />
              )
            }
          />
          {users && (
            <Route
              path="/admin/users"
              element={<Records key={pathname + actor.version} api={api} actor={actor} users />}
            />
          )}
          <Route path={history} element={<InspectionHistory api={apiInspections} />} />
          {supervisor && (
            <Route
              path="/supervisor/inspections/new"
              element={<Assigned api={apiInspections} select />}
            />
          )}
          <Route
            path={base + "/inspections/:id"}
            element={<InspectionPage api={apiInspections} />}
          />
          <Route path="*" element={<Navigate to={path} replace />} />
        </Routes>
      </main>
    </div>
  );
}
export function Pilot({ auth, config }: { auth: Provider; config: { url: string; key: string } }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }),
  );
  const [account, setAccount] = useState("");
  const [notice, setNotice] = useState("");
  const { pathname } = useLocation();
  const clear = useCallback(
    (message: string) => {
      client.clear();
      setAccount("");
      setNotice(message);
    },
    [client],
  );
  const expire = useCallback(() => clear("Your session ended. Sign in again."), [clear]);
  useEffect(() => auth.onExpiry(expire), [auth, expire]);
  const api = useMemo(() => apiFor(config, auth, account, expire), [config, auth, account, expire]);
  const [exiting, setExiting] = useState(false);
  async function leave(message = "") {
    setExiting(true);
    clear("");
    try {
      await auth.signOut();
      clear(message);
    } catch {
      window.location.replace("/login");
      return;
    }
    setExiting(false);
  }
  if (exiting) return <main className="empty">Signing out…</main>;
  if (!account)
    return pathname === "/login" ? (
      <Credentials
        notice={notice}
        submit={async (v) => {
          const session = await auth.login(v.email.trim(), v.password);
          setAccount(session.userId);
        }}
      />
    ) : (
      <Navigate to="/login" replace />
    );
  return (
    <QueryClientProvider client={client}>
      <Protected api={api} leave={leave} />
    </QueryClientProvider>
  );
}
