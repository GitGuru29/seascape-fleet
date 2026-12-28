import { build } from "vite";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// A file-openable visual review of the synthetic shell, never part of the Pages build.
const output = "dist-demo";
const result = await build({
  mode: "demo",
  build: {
    write: false,
    target: "es2022",
    assetsInlineLimit: 100000,
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
const chunks = result.output.filter((file) => file.type === "chunk");
const css = result.output.find((file) => file.fileName.endsWith(".css"));
if (chunks.length !== 1 || !css || chunks[0].imports.length || chunks[0].dynamicImports.length) {
  throw new Error("Expected a self-contained demo bundle");
}
const shell = await readFile("index.html", "utf8");
const html = shell
  .replace("</head>", () => `<style>${css.source}</style></head>`)
  .replace(
    /<script type="module" src="\/src\/main.tsx"><\/script>/,
    () => `<script type="module">${chunks[0].code.replaceAll("</script", "<\\/script")}</script>`,
  );
if (!html.includes("DEMO-001") || html.includes("src/main.tsx"))
  throw new Error("Demo packaging failed");
await mkdir(output, { recursive: true });
await writeFile(join(output, "preview.html"), html);
