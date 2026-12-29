import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  LogIn,
  CircleHelp,
  FlaskConical,
  Menu,
  PanelLeft,
  X,
  MapPin,
} from "lucide-react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Brand } from "../components/Brand";
import { Dialog } from "../components/Dialog";
import { layouts, type Workspace } from "../app/navigation";

function Navigation({ workspace, close }: { workspace: Workspace; close?: () => void }) {
  const [help, setHelp] = useState(false);
  const locationPath = useLocation().pathname;
  return (
    <div className="sidebar">
      <div className="brand-row">
        <Brand />
        {close && (
          <button aria-label="Close menu" className="icon-button" onClick={close}>
            <X />
          </button>
        )}
      </div>
      <nav aria-label="Main navigation">
        <span className="eyebrow">Workspace</span>
        {layouts[workspace].links.map(({ path, name, icon: Icon }) => (
          <NavLink
            key={path}
            end
            to={path}
            className={({ isActive }) =>
              isActive || (locationPath === "/" && path === "/supervisor") ? "active" : ""
            }
            onClick={close}
          >
            <Icon size={19} aria-hidden />
            {name}
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <NavLink to="/login" onClick={close} className="help">
          <LogIn size={18} aria-hidden />
          Sign-in preview
        </NavLink>
        <button className="help" onClick={() => setHelp(true)}>
          <CircleHelp size={18} aria-hidden />
          Demo guide
        </button>
        <div className="depot">
          <MapPin size={18} aria-hidden />
          <div>
            Demo depot<span>Colombo, Sri Lanka</span>
          </div>
        </div>
      </div>
      {help && (
        <Dialog title="Explore the demo" close={() => setHelp(false)}>
          <p>
            Switch workspaces from the profile menu. Search vehicles, review their example statuses
            and open the 27-item road checklist.
          </p>
          <p>
            Use Administrator to manage test accounts and assignments. All changes reset when you
            reload. Try a daily inspection on an assigned truck. Sample submissions stay in memory.
          </p>
        </Dialog>
      )}
    </div>
  );
}

export function WorkspaceLayout({ workspace }: { workspace: Workspace }) {
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const mobile = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const title = layouts[workspace].links.find((link) => link.path === pathname)?.name ?? "Fleet";
  useEffect(() => {
    document.title = title + " · Seascape Fleet";
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [pathname, title]);
  return (
    <div className={collapsed ? "shell collapsed" : "shell"}>
      <a
        className="skip"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to content
      </a>
      <aside id="sidebar">
        <Navigation workspace={workspace} />
      </aside>
      <dialog aria-label="Navigation" className="drawer" ref={mobile}>
        <Navigation workspace={workspace} close={() => mobile.current?.close()} />
      </dialog>
      <div className="workspace">
        <header className="topbar">
          <div className="flex items-center gap-3">
            <button
              className="mobile-menu icon-button"
              aria-label="Open menu"
              onClick={() => {
                mobile.current?.setAttribute("closedby", "any");
                mobile.current?.showModal();
              }}
            >
              <Menu size={22} />
            </button>
            <button
              className="desktop-menu icon-button"
              aria-label="Toggle sidebar"
              aria-expanded={!collapsed}
              aria-controls="sidebar"
              onClick={() => setCollapsed(!collapsed)}
            >
              <PanelLeft size={19} />
            </button>
            <span className="product-name">Fleet inspections</span>
          </div>
          <div className="flex items-center gap-3 sm:gap-5">
            <span className="demo-badge">
              <FlaskConical size={15} aria-hidden />
              Local demo
            </span>
            <label className="profile">
              <span className="avatar">{layouts[workspace].label.charAt(0)}1</span>
              <span className="profile-name">{layouts[workspace].label} 01</span>
              <ChevronDown size={16} aria-hidden />
              <select
                name="workspace"
                value={workspace}
                aria-label="Preview workspace"
                onChange={(event) =>
                  navigate(layouts[event.target.value as Workspace].links[0].path)
                }
              >
                {Object.entries(layouts).map(([key, l]) => (
                  <option value={key} key={key}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </header>
        <main id="main" tabIndex={-1} ref={main}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
