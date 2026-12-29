import { useState, type FormEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  KeyRound,
  UserRoundX,
  Ban,
  CheckCircle2,
  Truck,
  MapPin,
  Users,
  CalendarRange,
} from "lucide-react";
import { Dialog } from "../../components/Dialog";
import {
  accounts,
  fleet,
  type AssetType,
  type IdentifierStatus,
  type Role,
} from "../../../supabase/functions/_shared/contracts";
import { colomboDay } from "../../lib/dates";
import {
  assetTypeNames,
  canManage,
  describe,
  effective,
  fleetTabs,
  identifierStatusNames,
  labels,
  pageSize,
  roleNames,
  singular,
  vehicleLabel,
  type AdminAction,
  type Directory,
  type Entity,
  type Profile,
  type Row,
  type Write,
} from "./records";
type Edit = { action: AdminAction; row?: Row };
type Props = { data: Directory; actor: Profile; table: Entity; write: Write; demo: boolean };
const actionLabel = {
  create: "Add",
  update: "Edit",
  reset: "Reset password",
  disable: "Disable account",
  cancel: "Cancel assignment",
};
const tabIcons = { vehicles: Truck, drivers: Users, sites: MapPin, assignments: CalendarRange };
function Editor({
  data,
  table,
  write,
  demo,
  edit: { action, row },
  close,
  done,
}: Props & { edit: Edit; close: () => void; done: (message: string) => void }) {
  const user = row && "role" in row ? row : undefined;
  const [role, setRole] = useState<Role>(user?.role ?? "supervisor");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const basic = row && "active_from" in row ? row : undefined;
  const assign = row && "valid_from" in row ? row : undefined;
  const vehicleRow = row && "category" in row ? row : undefined;
  const [selectedAssetType, setSelectedAssetType] = useState<AssetType>(
    vehicleRow?.asset_type ?? "tipper",
  );
  const [selectedIdStatus, setSelectedIdStatus] = useState<IdentifierStatus>(
    vehicleRow?.identifier_status ?? "verified",
  );
  const [today] = useState(() => colomboDay(new Date()));
  const title =
    action === "update" || action === "create"
      ? actionLabel[action] + " " + singular[table]
      : actionLabel[action];
  const saving = action === "create" || action === "update";
  const id = "record-editor";
  const current = row ? describe(row, data)[0] : "";
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    if (
      user?.role === "junior" &&
      action === "update" &&
      user.site_memberships.some((m) => !data.sites.some((s) => s.id === m.site_id))
    ) {
      setProblem("Load the remaining sites before replacing this account’s scope.");
      return;
    }
    const value = (name: string) => String(form.get(name) ?? "").trim();
    const base = { idempotencyKey: key, action, ...(row ? { version: row.version } : {}) };
    const fields = Object.fromEntries(form);
    const dates = {
      active: form.has("active"),
      activeFrom: value("activeFrom"),
      activeUntil: value("activeUntil") || null,
    };
    const vehicleData =
      table === "vehicles"
        ? {
            siteId: value("siteId"),
            registration: value("registration").toUpperCase() || null,
            fleetCode: value("fleetCode").toUpperCase() || null,
            serialNo: value("serialNo") || null,
            yearOfManufacture: value("yearOfManufacture")
              ? Number(value("yearOfManufacture"))
              : null,
            assetType: selectedAssetType,
            identifierStatus: selectedIdStatus,
            ...dates,
          }
        : undefined;
    const parsed =
      table === "profiles"
        ? accounts.safeParse({
            ...base,
            action: action === "update" ? "change-role" : action,
            ...(row ? { userId: row.id } : {}),
            ...(action === "create"
              ? {
                  email: value("email").toLowerCase() || null,
                  employeeCode: value("employeeCode").toUpperCase() || null,
                  displayName: value("displayName"),
                }
              : {}),
            ...(action === "update"
              ? { employeeCode: value("employeeCode").toUpperCase() || null }
              : {}),
            ...(saving ? { role, scope: form.getAll("scope") } : {}),
          })
        : fleet.safeParse({
            ...base,
            entity: table,
            ...(row ? { id: row.id } : {}),
            ...(saving
              ? {
                  data:
                    table === "assignments"
                      ? { ...fields, validUntil: value("validUntil") || null }
                      : table === "vehicles"
                        ? vehicleData
                        : { ...fields, ...dates },
                }
              : {}),
          });
    if (!parsed.success) {
      setProblem(
        table === "profiles"
          ? (parsed.error.issues[0]?.message ?? "Check the Employee ID, email and site selection.")
          : "Check all fields, including start and end dates.",
      );
      return;
    }
    setBusy(true);
    setProblem("");
    try {
      const result = await write(parsed.data);
      if (result.temporaryPassword) {
        setSecret(result.temporaryPassword);
        return;
      }
      done(demo ? "Demo updated for this session." : "Changes saved.");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Change failed. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={secret ? "Temporary password" : title} close={close} busy={busy}>
      {secret ? (
        <div className="credential">
          <p>
            Give this temporary password to the verified employee through an approved private
            channel. It will only appear once.
          </p>
          <code>{secret}</code>
          <button
            className="primary"
            onClick={() => done("Employee must change their password at next sign-in.")}
          >
            Done
          </button>
        </div>
      ) : (
        <form
          id={id}
          className="editor"
          onSubmit={save}
          onChange={() => setKey(crypto.randomUUID())}
        >
          {demo && (
            <p className="demo-note">Use fictional details only. This preview resets on reload.</p>
          )}
          <fieldset disabled={busy}>
            {table === "profiles" && saving && (
              <>
                {user ? (
                  <>
                    <p>{user.display_name}</p>
                    <label>
                      Employee ID (optional)
                      <input
                        name="employeeCode"
                        maxLength={64}
                        placeholder={demo ? "DEMO-SUP-03" : "e.g. EMP-014"}
                        defaultValue={user.employee_code ?? ""}
                        autoComplete="off"
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label>
                      Display name
                      <input name="displayName" maxLength={120} required />
                    </label>
                    <label>
                      Employee ID (optional if email provided)
                      <input
                        name="employeeCode"
                        placeholder={demo ? "DEMO-SUP-03" : "e.g. EMP-014"}
                        maxLength={64}
                        autoComplete="off"
                      />
                    </label>
                    <label>
                      Individual email (optional if Employee ID provided)
                      <input
                        name="email"
                        type="email"
                        placeholder={demo ? "user@example.invalid" : "Company or personal email"}
                        maxLength={254}
                        autoComplete="off"
                      />
                    </label>
                  </>
                )}
                <label>
                  Role
                  <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                    {Object.entries(roleNames).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                {role === "junior" && (
                  <fieldset className="scope">
                    <legend>Assigned sites</legend>
                    {data.sites
                      .filter((s) => s.active)
                      .map((s) => (
                        <label className="check" key={s.id}>
                          <input
                            type="checkbox"
                            name="scope"
                            value={s.id}
                            defaultChecked={user?.site_memberships.some((m) => m.site_id === s.id)}
                          />
                          {s.name}
                        </label>
                      ))}
                  </fieldset>
                )}
                {role === "supervisor" && <p>Vehicle access is managed in Assignments.</p>}
                {!user && (
                  <label className="check">
                    <input type="checkbox" required />I verified this employee’s identity and
                    sign-in details.
                  </label>
                )}
              </>
            )}
            {saving && table === "sites" && (
              <label>
                Site name
                <input
                  name="name"
                  maxLength={120}
                  defaultValue={basic && "name" in basic ? basic.name : ""}
                  required
                />
              </label>
            )}
            {saving && table === "vehicles" && (
              <>
                <label>
                  Asset type
                  <select
                    name="assetType"
                    value={selectedAssetType}
                    onChange={(e) => setSelectedAssetType(e.target.value as AssetType)}
                  >
                    {Object.entries(assetTypeNames).map(([k, v]) => (
                      <option value={k} key={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Identifier status
                  <select
                    name="identifierStatus"
                    value={selectedIdStatus}
                    onChange={(e) => setSelectedIdStatus(e.target.value as IdentifierStatus)}
                  >
                    {Object.entries(identifierStatusNames).map(([k, v]) => (
                      <option value={k} key={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Fleet code
                  <input
                    name="fleetCode"
                    maxLength={32}
                    placeholder={demo ? "e.g. DEMO-V-07" : "e.g. FLT-01"}
                    defaultValue={vehicleRow?.fleet_code ?? ""}
                    required={selectedIdStatus === "pending_plate"}
                  />
                </label>
                <label>
                  {selectedIdStatus === "verified"
                    ? "Vehicle registration"
                    : "Vehicle registration (optional)"}
                  <input
                    name="registration"
                    maxLength={32}
                    defaultValue={vehicleRow?.registration ?? ""}
                    required={selectedIdStatus === "verified"}
                  />
                </label>
                <label>
                  {selectedIdStatus === "serial_only"
                    ? "Serial number"
                    : "Serial number (optional)"}
                  <input
                    name="serialNo"
                    maxLength={64}
                    defaultValue={vehicleRow?.serial_no ?? ""}
                    required={selectedIdStatus === "serial_only"}
                  />
                </label>
                <label>
                  Year of manufacture (optional)
                  <input
                    name="yearOfManufacture"
                    type="number"
                    min={1950}
                    max={2100}
                    step={1}
                    defaultValue={vehicleRow?.year_of_manufacture ?? ""}
                  />
                </label>
                {["trailer", "other"].includes(selectedAssetType) && (
                  <p>
                    Registered in fleet directory. Daily inspections stay disabled until an approved
                    checklist is published for this asset type.
                  </p>
                )}
                {["forklift", "loader"].includes(selectedAssetType) && (
                  <p>
                    Uses the provisional {selectedAssetType} checklist in local demo mode (awaiting
                    company sign-off for production).
                  </p>
                )}
              </>
            )}
            {saving && table === "drivers" && (
              <>
                <label>
                  Employee code
                  <input
                    name="employeeCode"
                    maxLength={64}
                    defaultValue={basic && "employee_code" in basic ? basic.employee_code : ""}
                    required
                  />
                </label>
                <label>
                  Display name
                  <input
                    name="displayName"
                    maxLength={120}
                    defaultValue={basic && "employee_code" in basic ? basic.display_name : ""}
                    required
                  />
                </label>
              </>
            )}
            {saving && (table === "vehicles" || table === "drivers") && (
              <label>
                Site
                <select
                  name="siteId"
                  required
                  defaultValue={basic && "site_id" in basic ? basic.site_id : ""}
                >
                  <option value="">Choose site</option>
                  {data.sites.map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.name}
                      {!s.active ? " (inactive)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {saving && table !== "profiles" && table !== "assignments" && (
              <>
                <div className="date-pair">
                  <label>
                    Active from
                    <input
                      name="activeFrom"
                      type="date"
                      required
                      defaultValue={basic?.active_from ?? today}
                    />
                  </label>
                  <label>
                    Active until
                    <input
                      name="activeUntil"
                      type="date"
                      defaultValue={basic?.active_until ?? ""}
                    />
                  </label>
                </div>
                <label className="check">
                  <input type="checkbox" name="active" defaultChecked={basic?.active ?? true} />
                  Active
                </label>
              </>
            )}
            {saving && table === "assignments" && (
              <>
                {assign ? (
                  <p>
                    {current} · From {assign.valid_from}
                  </p>
                ) : (
                  <>
                    <label>
                      Vehicle
                      <select name="vehicleId" defaultValue="" required>
                        <option value="">Select vehicle</option>
                        {data.vehicles
                          .filter(
                            (v) =>
                              v.active &&
                              ["tipper", "prime_mover", "truck", "forklift", "loader"].includes(
                                v.asset_type ?? (v.category === "road" ? "truck" : "other"),
                              ),
                          )
                          .map((v) => (
                            <option key={v.id} value={v.id}>
                              {vehicleLabel(v)}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Supervisor
                      <select name="supervisorId" defaultValue="" required>
                        <option value="">Select supervisor</option>
                        {data.profiles
                          .filter((p) => p.active && p.role === "supervisor")
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.employee_code
                                ? p.employee_code + " · " + p.display_name
                                : p.display_name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Start date
                      <input
                        type="date"
                        name="validFrom"
                        defaultValue={today}
                        min={today}
                        required
                      />
                    </label>
                  </>
                )}
                <label>
                  End date (inclusive)
                  <input
                    name="validUntil"
                    type="date"
                    min={today}
                    defaultValue={assign?.valid_until ?? ""}
                  />
                </label>
              </>
            )}
            {!saving && (
              <p>
                <strong>{current}</strong> ·{" "}
                {action === "reset"
                  ? "This requires a new password before access."
                  : action === "disable"
                    ? "Access will stop immediately. The account history will remain."
                    : "This vehicle assignment will end immediately. Its history will remain."}
              </p>
            )}
            {(!saving || (action === "update" && table === "profiles")) && (
              <label className="check">
                <input type="checkbox" required />I confirm this{" "}
                {action === "reset" ? "identity-verified reset" : "change"}.
              </label>
            )}
          </fieldset>
          {problem && <p role="alert">{problem}</p>}
          <div className="form-actions">
            <button type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button
              type="submit"
              className={action === "disable" || action === "cancel" ? "primary danger" : "primary"}
              disabled={busy}
            >
              {busy ? "Saving…" : saving ? "Save " + singular[table] : title}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function DirectoryPanel({
  data,
  actor,
  table,
  write,
  demo,
  select,
  page,
  setPage,
  hasNext,
}: Props & {
  select: (table: Entity) => void;
  page: number;
  setPage: (n: number) => void;
  hasNext: boolean;
}) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [notice, setNotice] = useState("");
  const users = table === "profiles";
  const allowed = canManage(actor.role, table);
  const [today] = useState(() => colomboDay(new Date()));
  const rows: Row[] = demo
    ? data[table].slice(page * pageSize, (page + 1) * pageSize)
    : data[table];
  function open(action: AdminAction, row?: Row) {
    setNotice("");
    setEdit(row ? { action, row } : { action });
  }
  return (
    <section className="directory">
      <div className="heading-row">
        <div>
          <h1>{users ? "Users" : allowed ? "Fleet management" : "Fleet directory"}</h1>
          <p className="subtitle">
            {demo
              ? allowed
                ? "Synthetic records · Changes reset on reload"
                : "View only · Managed by Administrator"
              : roleNames[actor.role] +
                " · " +
                actor.display_name +
                (allowed || users ? "" : " · View only (managed by Administrator)")}
          </p>
        </div>
        {allowed && (
          <button className="primary" onClick={() => open("create")}>
            <Plus size={17} aria-hidden />
            Add {singular[table]}
          </button>
        )}
      </div>
      {!users && (
        <div className="fleet-tabs">
          {fleetTabs.map((t) => {
            const Icon = tabIcons[t];
            return (
              <button
                key={t}
                onClick={() => {
                  setNotice("");
                  select(t);
                }}
                aria-pressed={table === t}
              >
                <Icon aria-hidden size={17} />
                {labels[t]}
              </button>
            );
          })}
        </div>
      )}
      {notice && (
        <output className="saved">
          <CheckCircle2 size={17} />
          {notice}
        </output>
      )}
      <div className="directory-table">
        <h2>{labels[table]}</h2>
        {!rows.length && <p className="intro">No {labels[table].toLowerCase()} to show.</p>}
        {rows.map((row) => {
          const [name, sub, detail] = describe(row, data);
          const status = effective(row, today);
          const readOnly =
            !allowed ||
            row.id === actor.id ||
            (users && status === "Inactive") ||
            (table === "assignments" && ["Cancelled", "Ended"].includes(status));
          return (
            <div className="directory-row" key={row.id}>
              <div>
                <strong>{name}</strong>
                <small>{sub}</small>
              </div>
              <span className="row-detail">{detail}</span>
              <span className={status === "Active" ? "status submitted" : "status not-started"}>
                {status}
              </span>
              <div className="row-actions">
                {!readOnly && (
                  <>
                    <button
                      aria-label={"Edit " + name}
                      title="Edit"
                      onClick={() => open("update", row)}
                    >
                      <Pencil size={16} />
                    </button>
                    {users && (
                      <>
                        <button
                          aria-label={"Reset password for " + name}
                          title="Reset password"
                          onClick={() => open("reset", row)}
                        >
                          <KeyRound size={17} />
                        </button>
                        <button
                          aria-label={"Disable " + name}
                          title="Disable"
                          onClick={() => open("disable", row)}
                        >
                          <UserRoundX size={17} />
                        </button>
                      </>
                    )}
                    {table === "assignments" && (
                      <button
                        aria-label={"Cancel assignment for " + name}
                        title="Cancel assignment"
                        onClick={() => open("cancel", row)}
                      >
                        <Ban size={16} />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
        {(page > 0 || hasNext) && (
          <div className="pager">
            <button
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft />
            </button>
            Page {page + 1}
            <button disabled={!hasNext} onClick={() => setPage(page + 1)} aria-label="Next page">
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
      {edit && (
        <Editor
          data={data}
          actor={actor}
          table={table}
          write={write}
          demo={demo}
          edit={edit}
          close={() => setEdit(null)}
          done={(message) => {
            setNotice(message);
            setEdit(null);
          }}
        />
      )}
    </section>
  );
}
