import { InspectionPage, InspectionHistory, Assigned } from "../inspections/Pages";
import { AuditView } from "../reporting/Audit";
import { DefectsView } from "../reporting/Defects";
import { ExecutiveOverview } from "../reporting/Executive";
import { HealthView } from "../reporting/Health";
import { ReportsView } from "../reporting/Reports";
import { LiveTemplates } from "../templates/LiveTemplates";
import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import {
  Activity,
  ClipboardCheck,
  FileSpreadsheet,
  LayoutGrid,
  LogOut,
  ScrollText,
  ShieldAlert,
  Users,
  Truck,
} from "lucide-react";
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
  const apiTemplates = useMemo(() => api.templates(), [api]);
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
        : "/executive";
  const users = actor.role === "admin" && pathname === "/admin/users";
  const apiInspections = api.inspections(actor.role);
  const apiReporting = api.reporting(actor.role);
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
          {actor.employee_code ? actor.employee_code + " · " : ""}
          {actor.display_name} · {roleNames[actor.role]}
        </span>
        <button onClick={() => leave()}>
          <LogOut size={17} />
          Sign out
        </button>
      </header>
      <main>
        <nav aria-label="Workspace">
          {!supervisor && (
            <NavLink end to="/executive">
              <LayoutGrid size={18} /> Overview
            </NavLink>
          )}
          <NavLink
            end
            to={
              supervisor
                ? "/supervisor"
                : actor.role === "admin"
                  ? "/admin/fleet"
                  : "/executive/vehicles"
            }
          >
            <Truck size={18} /> {supervisor ? "Today's fleet" : "Fleet"}
          </NavLink>
          {actor.role === "admin" && (
            <NavLink to="/admin/users">
              <Users size={18} /> Users
            </NavLink>
          )}
          <NavLink to={history}>History</NavLink>
          {supervisor && (
            <NavLink to="/supervisor/checklist">
              <ClipboardCheck size={18} /> Checklists
            </NavLink>
          )}
          {!supervisor && (
            <>
              <NavLink to="/executive/defects">
                <ShieldAlert size={18} /> Defects
              </NavLink>
              <NavLink to="/executive/reports">
                <FileSpreadsheet size={18} /> Reports
              </NavLink>
            </>
          )}
          {actor.role === "senior" && (
            <NavLink to="/executive/integrations">
              <Activity size={18} /> Sync health
            </NavLink>
          )}
          {actor.role === "admin" && (
            <>
              <NavLink to="/admin/templates">
                <ClipboardCheck size={18} /> Templates
              </NavLink>
              <NavLink to="/admin/integrations">
                <Activity size={18} /> Integrations
              </NavLink>
              <NavLink to="/admin/audit">
                <ScrollText size={18} /> Audit log
              </NavLink>
            </>
          )}
        </nav>
        <Routes>
          <Route
            path={
              supervisor
                ? "/supervisor"
                : actor.role === "admin"
                  ? "/admin/fleet"
                  : "/executive/vehicles"
            }
            element={
              supervisor ? (
                <Assigned api={apiInspections} />
              ) : (
                <Records key={pathname + actor.version} api={api} actor={actor} users={false} />
              )
            }
          />
          {!supervisor && (
            <>
              <Route path="/executive" element={<ExecutiveOverview reporting={apiReporting} />} />
              <Route
                path="/executive/defects"
                element={<DefectsView reporting={apiReporting} inspections={apiInspections} />}
              />
              <Route path="/executive/reports" element={<ReportsView reporting={apiReporting} />} />
            </>
          )}
          {actor.role === "senior" && (
            <Route
              path="/executive/integrations"
              element={<HealthView reporting={apiReporting} />}
            />
          )}
          {actor.role === "admin" && (
            <>
              <Route path="/admin/templates" element={<LiveTemplates reader={apiTemplates} />} />
              <Route path="/admin/integrations" element={<HealthView reporting={apiReporting} />} />
              <Route path="/admin/audit" element={<AuditView reporting={apiReporting} />} />
            </>
          )}
          {users && (
            <Route
              path="/admin/users"
              element={<Records key={pathname + actor.version} api={api} actor={actor} users />}
            />
          )}
          <Route
            path={history}
            element={
              <InspectionHistory
                api={apiInspections}
                reporting={supervisor ? undefined : apiReporting}
              />
            }
          />
          {supervisor && (
            <>
              <Route
                path="/supervisor/checklist"
                element={<LiveTemplates reader={apiTemplates} />}
              />
              <Route
                path="/supervisor/inspections/new"
                element={<Assigned api={apiInspections} select />}
              />
            </>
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
  const [restoring, setRestoring] = useState(true);
  const [notice, setNotice] = useState("");
  const [revoking, setRevoking] = useState(false);
  const ignoreSignOut = useRef(false);
  const { pathname } = useLocation();
  const clear = useCallback(
    (message: string) => {
      client.clear();
      setAccount("");
      setNotice(message);
    },
    [client],
  );
  const onSignedOut = useCallback(() => {
    if (!ignoreSignOut.current) clear("Your session ended. Sign in again.");
  }, [clear]);
  const expire = useCallback(() => {
    clear("Your session ended. Sign in again.");
    setRevoking(true);
  }, [clear]);
  useEffect(() => {
    if (!revoking) return;
    ignoreSignOut.current = true;
    void auth
      .signOut()
      .catch(() => {})
      .finally(() => {
        ignoreSignOut.current = false;
        setRevoking(false);
      });
  }, [auth, revoking]);
  useEffect(() => {
    let cancelled = false;
    void auth
      .session()
      .then((s) => {
        if (!cancelled) setAccount(s?.userId ?? "");
      })
      .catch(() => {
        if (!cancelled) setAccount("");
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });
    return () => {
      cancelled = true;
    };
  }, [auth]);
  useEffect(() => auth.onExpiry(onSignedOut), [auth, onSignedOut]);
  const api = useMemo(() => apiFor(config, auth, account, expire), [config, auth, account, expire]);
  const [exiting, setExiting] = useState(false);
  async function leave(message = "") {
    setExiting(true);
    clear("");
    ignoreSignOut.current = true;
    try {
      await auth.signOut();
      clear(message);
    } catch {
      window.location.replace("/login");
      return;
    } finally {
      ignoreSignOut.current = false;
    }
    setExiting(false);
  }
  if (exiting) return <main className="empty">Signing out…</main>;
  if (restoring)
    return (
      <main className="empty">
        <output>Restoring session…</output>
      </main>
    );
  if (!account)
    return pathname === "/login" ? (
      <Credentials
        notice={notice}
        submit={async (v) => {
          const session = await auth.login(v.identifier.trim(), v.password);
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
