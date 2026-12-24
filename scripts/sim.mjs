// Runs lesson code in Node with the practice model. Used to record the lesson films and to test the lessons.
import { transformSync, buildSync } from "esbuild";
import { readFileSync } from "node:fs";
import { split } from "./split.mjs";
const load = async (f) => import("data:text/javascript;base64," + Buffer.from(buildSync({ entryPoints: [f], bundle: true, write: false, format: "esm" }).outputFiles[0].text).toString("base64"));
export const { createLab } = await load("src/runtime.ts");
export const { practice } = await load("src/practice.ts");
export const { lessons } = await load("src/lessons.ts");
export const code = (id) => split(readFileSync(`lessons/${id}.ts`, "utf8"));
export async function sim(ts, s) {
  const js = transformSync(ts, { loader: "ts", format: "cjs" }).code, events = [], answers = [];
  const post = (e) => events.push(e);
  let calls = 0;
  const lab = createLab(post, async (kind, p) => {
    if (kind === "ask") { post({ k: "ask", question: p }); post({ k: "decided", ok: !!s.approve, question: p }); return !!s.approve; }
    if (++calls > 30) throw new Error("Stopped: 30 model calls in one run.");
    post({ k: "request", body: p });
    try { const body = practice(p, s.quirks); post({ k: "response", body }); return body; } catch (e) { post({ k: "fail", text: e.message }); throw e; }
  });
  let error;
  try {
    const m = { exports: {} };
    new Function("require", "module", "exports", js)(() => lab, m, m.exports);
    for (const t of s.tasks) { post({ k: "task", text: t }); const a = String(await m.exports.agent(t)); answers.push(a); post({ k: "answer", text: a }); }
  } catch (e) { error = e.message; post({ k: "crash", text: error }); }
  return { events, answers, world: { ...lab.state }, error };
}
