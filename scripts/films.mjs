// Records one film per lesson: real events from real runs, plus captions.
import { writeFileSync, mkdirSync } from "node:fs";
import { lessons, code, sim } from "./sim.mjs";
import { captions } from "./captions.mjs";
const T = (id) => lessons.find((l) => l.id === id).run;
const cuts = {
  "01": [["solution", T("01")]],
  "02": [["start", T("02")], ["solution", T("02")]],
  "03": [["solution", T("03")]],
  "04": [["solution", T("04")]],
  "05": [["solution", T("05")]],
  "06": [["start", T("06")], ["solution", T("06")]],
  "07": [["start", T("07"), 7], ["solution", T("07"), 7]],
  "08": [["start", T("08"), 7], ["solution", { ...T("08"), approve: false }, 7]],
  "09": [["solution", T("09"), 7]],
  "10": [["solution", T("10"), 10]],
  "11": [["start", { ...T("11"), approve: true }]],
};
const films = {}; let bad = 0;
for (const [id, segs] of Object.entries(cuts)) {
  const ev = [];
  for (const [v, s, from = 0] of segs) {
    const r = (await sim(code(id)[v], s)).events;
    if (ev.length || from) ev.push({ k: "reset" });
    ev.push(...r.slice(from));
  }
  const caps = captions[id] ?? [];
  if (caps.length !== ev.length || process.argv.includes("--list")) {
    if (caps.length !== ev.length) { bad++; console.log(`film ${id}: ${ev.length} events, ${caps.length} captions`); }
    ev.forEach((e, i) => console.log(`  ${id}.${i} ${e.k} ${e.k === "request" ? "items:" + e.body.input.length : e.k === "response" ? e.body.output.map((o) => o.name ?? o.content[0].text).join(",") : e.name ?? e.text ?? e.question ?? ""} ${e.result ?? e.ok ?? ""}`.slice(0, 170)));
  }
  films[id] = ev.map((e, i) => ({ ...e, ...(e.k === "request" ? { body: { model: "practice", ...e.body, store: false } } : {}), cap: caps[i] ?? "" }));
}
if (bad) process.exit(1);
mkdirSync("build", { recursive: true });
writeFileSync("build/films.json", JSON.stringify(films));
