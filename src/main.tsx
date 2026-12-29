import type { Connect } from "./features/auth/provider";
import { localConfig } from "./features/auth/provider";
import { StrictMode } from "react";
import { createBrowserRouter, createHashRouter, RouterProvider } from "react-router-dom";
import { createRoot } from "react-dom/client";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "./styles/main.css";
import "./styles/management.css";
import "./styles/inspections.css";
import "./styles/reporting.css";
import { AuthLayout } from "./layouts/AuthLayout";

const root = createRoot(document.getElementById("root")!);
if (import.meta.env.MODE === "demo") {
  const { DemoApp } = await import("./app/DemoApp");
  const makeRouter = location.protocol === "file:" ? createHashRouter : createBrowserRouter;
  const router = makeRouter([{ path: "*", element: <DemoApp /> }]);
  root.render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
} else if (import.meta.env.DEV && import.meta.env.MODE === "pilot") {
  const config = localConfig(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  );
  if (config) {
    const sdk = "/.local-sdk/auth.js";
    const { connect }: { connect: Connect } = await import(/* @vite-ignore */ sdk);
    const { Pilot } = await import("./features/auth/Pilot");
    root.render(
      <StrictMode>
        <RouterProvider
          router={createBrowserRouter([
            {
              path: "*",
              element: <Pilot auth={connect(config.url, config.key)} config={config} />,
            },
          ])}
        />
      </StrictMode>,
    );
  } else
    root.render(
      <main className="empty">Set the local Supabase URL and public key in .env.local.</main>,
    );
} else {
  root.render(
    <StrictMode>
      <AuthLayout />
    </StrictMode>,
  );
}
