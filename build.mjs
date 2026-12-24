import { build, buildSync } from "esbuild";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { split } from "./scripts/split.mjs";

execFileSync("node", ["scripts/films.mjs"], { stdio: "inherit" }); // records the lesson films
rmSync("dist", { recursive: true, force: true }); mkdirSync("dist");
const virtual = {
  name: "virtual", setup(b) {
    b.onResolve({ filter: /^(runtime:source|lessons:code)$/ }, (a) => ({ path: a.path, namespace: "v" }));
    b.onLoad({ filter: /.*/, namespace: "v" }, (a) => a.path === "runtime:source"
      ? { loader: "text", contents: buildSync({ entryPoints: ["src/runtime.ts"], bundle: true, write: false, format: "iife", globalName: "LabRuntime" }).outputFiles[0].text }
      : { loader: "json", contents: JSON.stringify(Object.fromEntries(readdirSync("lessons").map((f) => [f.slice(0, 2), split(readFileSync(`lessons/${f}`, "utf8"))]))) });
  },
};
const common = { bundle: true, format: "iife", target: "es2022", outdir: "dist", minify: true, logLevel: "warning" };
await build({ ...common, entryPoints: { app: "src/app.ts" }, plugins: [virtual], loader: { ".ttf": "file", ".svg.txt": "text", ".txt": "text" }, assetNames: "[name]", outdir: "dist" });
await build({ ...common, entryPoints: { "editor.worker": "node_modules/monaco-editor/esm/vs/editor/editor.worker.js", "ts.worker": "node_modules/monaco-editor/esm/vs/language/typescript/ts.worker.js" } });
cpSync("public", "dist", { recursive: true }); cpSync("src/index.html", "dist/index.html");
// app.css already holds the editor's styles; the site's own come after them.
import { appendFileSync } from "node:fs"; appendFileSync("dist/app.css", "\n" + readFileSync("src/app.css", "utf8"));
