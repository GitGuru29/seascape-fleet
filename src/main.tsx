import { StrictMode } from "react";
import { BrowserRouter, HashRouter } from "react-router-dom";
import { createRoot } from "react-dom/client";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "./styles/main.css";
import { AuthLayout } from "./layouts/AuthLayout";

const root = createRoot(document.getElementById("root")!);
if (import.meta.env.MODE === "demo") {
  const { DemoApp } = await import("./app/DemoApp");
  const Router = location.protocol === "file:" ? HashRouter : BrowserRouter;
  root.render(
    <StrictMode>
      <Router>
        <DemoApp />
      </Router>
    </StrictMode>,
  );
} else {
  root.render(
    <StrictMode>
      <AuthLayout />
    </StrictMode>,
  );
}
