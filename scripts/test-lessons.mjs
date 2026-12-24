import { lessons, code, sim } from "./sim.mjs";
let bad = 0;
for (const l of lessons) for (const v of ["solution", "start"]) {
  let src = code(l.id)[v];
  const res = [];
  for (const c of l.checks) res.push(await c.test((s) => sim(src, s)));
  const pass = res.every((r) => r === true);
  if (pass !== (v === "solution")) bad++;
  console.log(l.id, v.padEnd(8), pass === (v === "solution") ? "as expected" : "WRONG", v === "solution" ? res.filter((r) => r !== true).join(" | ") : res.map((r) => (r === true ? "ok" : r)).join(" | "));
}
process.exit(bad ? 1 : 0);
