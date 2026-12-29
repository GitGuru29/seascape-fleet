import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { productionConfig, type PublicConfig } from "./src/features/auth/provider.ts";

export function applySupabaseCsp(headersContent: string, cfg: PublicConfig | null) {
  if (!cfg) return headersContent;
  const target = "connect-src 'self';";
  if (!headersContent.includes(target)) {
    throw new Error("Expected strict default connect-src directive in public/_headers.");
  }
  return headersContent.replace(target, `connect-src 'self' ${cfg.url};`);
}

function securityHeadersPlugin(mode: string): Plugin {
  return {
    name: "seascape-security-headers",
    apply: "build",
    writeBundle(options) {
      if (mode === "demo" || mode === "pilot" || !options.dir) return;
      const env = loadEnv(mode, process.cwd(), "VITE_");
      const cfg = productionConfig(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY);
      if (!cfg) return;
      const headersPath = join(options.dir, "_headers");
      if (!existsSync(headersPath)) return;
      const updated = applySupabaseCsp(readFileSync(headersPath, "utf8"), cfg);
      writeFileSync(headersPath, updated, "utf8");
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), securityHeadersPlugin(mode)],
  server: { port: 5173, strictPort: true },
  build: { target: "es2022" },
}));
