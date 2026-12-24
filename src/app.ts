import { lessons, type Lesson } from "./lessons";
import { Editor } from "./editor";
import { Player, pretty, type Shot } from "./stage";
import { providers, find, findRoute, listModels, type Route } from "./provider";
import { run } from "./runner";
import type { Ev, Json, RunRecord } from "./types";
import codes from "lessons:code";
import films from "../build/films.json";
import { brain } from "./brain";
import LOOP from "./loop.svg.txt";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// ---- What is remembered. Progress and code stay in this browser. The key stays in this tab only.
interface Saved { done: string[]; code: Record<string, string>; step: string; provider: string; models: Record<string, string>; seen: string[] }
const KEY = "rxstack-harness-lab";
const saved: Saved = { done: [], code: {}, step: "01", provider: "practice", models: {}, seen: [] };
try { Object.assign(saved, JSON.parse(localStorage.getItem(KEY) ?? "{}")); } catch { /* private window */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private window */ } };
const keys: Record<string, string> = {};
try { Object.assign(keys, JSON.parse(sessionStorage.getItem(KEY) ?? "{}")); } catch { /* private window */ }
const keepKeys = () => { try { sessionStorage.setItem(KEY, JSON.stringify(keys)); } catch { /* private window */ } };
const lists: Record<string, string[]> = {}; // the models each key can use
if (find(saved.provider)?.real ? !keys[saved.provider] || !saved.models[saved.provider] : saved.provider !== "practice") saved.provider = "practice";

let lesson: Lesson = lessons.find((l) => l.id === saved.step) ?? lessons[0];
let route: Route = "none", editor: Editor, film: Player, stage: Player;
let stop: (() => void) | undefined, busy = false, hint = 0;

// ---- First page
const loop = $("#loop"); loop.innerHTML = LOOP.replace(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"[^>]*>(<\/circle>)?/, (_m, x, y, r) => brain(+x, +y, +r * 1.12));
let picked = saved.provider;

function welcome() {
  $("#providers").innerHTML = providers.map((p) => `<label class="${p.ready ? "" : "off"}"><input type="radio" name="provider" id="p-${p.id}" value="${p.id}" ${p.ready ? "" : "disabled"} ${p.id === picked ? "checked" : ""}><span><b>${p.name}</b>${p.about}</span></label>`).join("");
  $("#outline").innerHTML = lessons.map((l) => `<li><a href="#step-${l.id}">${esc(l.title)}</a>${saved.done.includes(l.id) ? " <b>done</b>" : ""}</li>`).join("");
  const p = find(picked), real = !!p.real, can = route !== "none";
  $("#real").hidden = !real; $("#cannot").hidden = can; $("#can").hidden = !can;
  const ids = lists[picked] ?? [];
  if (real) {
    $("#cannot b").textContent = `${p.name} doesn't work on this hosted page.`;
    $("#key-form label").textContent = `${p.name} API key`; $<HTMLInputElement>("#key").placeholder = keys[picked] ? "Saved in this tab" : p.real!.hint;
    $("#key-about").textContent = `The key stays in this tab and is gone when you close it. It is sent only to ${p.name}, and your agent's code can't see it. ${p.real!.note ?? ""}`;
    // Start on a small model: every step sends several requests.
    const start = ids.includes(saved.models[picked]) ? saved.models[picked] : ids.find((i) => p.real!.small.test(i)) ?? ids[0];
    $("#model").innerHTML = ids.map((i) => `<option ${i === start ? "selected" : ""}>${esc(i)}</option>`).join("");
  }
  $("#model-row").hidden = !ids.length; $("#forget").hidden = !keys[picked];
  const go = $<HTMLButtonElement>("#go");
  go.disabled = real && (!can || !keys[picked] || !$<HTMLSelectElement>("#model").value);
  go.textContent = saved.done.length || lesson.id !== "01" ? `Continue with step ${+lesson.id}` : "Start with step 1";
}
$("#providers").addEventListener("change", (e) => { picked = (e.target as HTMLInputElement).value; $("#key-note").textContent = ""; $<HTMLInputElement>("#key").value = ""; welcome(); });
$("#key-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const box = $<HTMLInputElement>("#key"), say = $("#key-note"), id = picked, typed = box.value.trim() || keys[id];
  if (!typed) { say.textContent = "Paste your key first."; return; }
  say.textContent = `Asking ${find(id).name} which models this key can use...`;
  try {
    const ids = await listModels(id, typed);
    if (!ids.length) throw new Error("This key works, but it has no model that fits this course.");
    keys[id] = typed; keepKeys(); lists[id] = ids; if (id !== picked) return; box.value = "";
    say.textContent = "The key works. Now choose a model.";
  } catch (err) { if (id === picked) say.textContent = (err as Error).message; }
  welcome();
});
$("#forget").addEventListener("click", () => { delete keys[picked]; delete lists[picked]; keepKeys(); $("#key-note").textContent = "The key is gone from this tab."; if (saved.provider === picked) { saved.provider = "practice"; save(); } welcome(); chip(); });
$("#go").addEventListener("click", () => {
  saved.provider = picked; if (find(picked).real) saved.models[picked] = $<HTMLSelectElement>("#model").value;
  save(); chip(); location.hash = `step-${lesson.id}`;
});

// ---- Header
function chip() { $("#using").textContent = saved.models[saved.provider] && saved.provider !== "practice" ? saved.models[saved.provider] : "Practice model"; }
function steps() {
  $("#steps").innerHTML = lessons.map((l) => `<a href="#step-${l.id}" ${l === lesson && !$("#lab").hidden ? 'aria-current="step"' : ""} class="${saved.done.includes(l.id) ? "done" : ""}" title="${esc(l.title)}"><span>${+l.id}</span></a>`).join("");
  const nav = $("#steps"), at = nav.querySelector<HTMLElement>("[aria-current]");
  if (at) nav.scrollLeft = at.offsetLeft - nav.offsetLeft - nav.clientWidth / 2 + 18;
}

// ---- A lesson
function open(l: Lesson) {
  if (busy) stop?.();
  lesson = l; saved.step = l.id; hint = 0; save();
  $("#title").textContent = `${+l.id}. ${l.title}`; $("#lead").textContent = l.lead;
  $("#body").innerHTML = l.body.map((p) => `<p>${p}</p>`).join("");
  $("#goals").innerHTML = l.goals.map((g) => `<li>${esc(g)}</li>`).join("");
  $("#hints").innerHTML = ""; $("#hint").hidden = false; $("#hint").textContent = "Give me a hint"; $("#solution").textContent = l.id === "11" ? "Show an example" : "Show solution";
  $("#lesson").scrollTop = 0;
  editor.open(l.id, saved.code[l.id] ?? codes[l.id].start);
  $<HTMLTextAreaElement>("#task").value = l.run.tasks.join("\n");
  $("#calls").innerHTML = `<p class="empty">Run your code to see each request and response in full.</p>`;
  $("#console").innerHTML = `<p class="empty">Output of <code>console.log</code> appears here.</p>`;
  listChecks(); stage.load([], false); note(""); steps(); tab("run"); next();
  $("#real-note").hidden = !(saved.provider !== "practice" && l.run.quirks);
  const first = !saved.seen.includes(l.id), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  film.load((films as unknown as Record<string, Shot[]>)[l.id], first && !calm);
  if (first) { saved.seen.push(l.id); save(); }
}
function next() {
  const n = lessons[lessons.indexOf(lesson) + 1], done = saved.done.includes(lesson.id);
  const a = $<HTMLAnchorElement>("#next");
  a.hidden = !n; if (n) { a.href = `#step-${n.id}`; a.textContent = `${done ? "Next" : "Skip"}: ${n.title}`; a.className = done ? "button" : ""; }
  $("#finished").hidden = !(saved.done.length === lessons.length);
}
const note = (t: string) => { $("#note").textContent = t; };

function tab(id: string) {
  document.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === id)));
  document.querySelectorAll<HTMLElement>("[data-pane]").forEach((p) => (p.hidden = p.dataset.pane !== id));
}
/** On narrow screens one of three views is shown. */
function view(id: string) { $("#lab").dataset.view = id; document.querySelectorAll<HTMLElement>("[data-view-to]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.viewTo === id))); }
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement, a = t.closest<HTMLElement>("[data-tab]"), b = t.closest<HTMLElement>("[data-view-to]");
  if (a) tab(a.dataset.tab!); if (b) view(b.dataset.viewTo!);
});

function setBusy(on: boolean, text = "") {
  busy = on; note(text);
  $("#run").textContent = on ? "Stop" : "Run"; $<HTMLButtonElement>("#check").disabled = on;
}
async function compiled(): Promise<string | undefined> {
  const out = await editor.compile();
  if ("js" in out) return out.js;
  note(out.error); view("code"); return undefined;
}

// ---- Run: the learner's code, the chosen provider, the stage
const ask = async (question: string) => { await stage.settled(); return new Promise<boolean>((done) => {
  tab("run"); view("run");
  $("#ask p").textContent = question; $("#ask").hidden = false;
  const end = (v: boolean) => { $("#ask").hidden = true; done(v); };
  $("#yes").onclick = () => end(true); $("#no").onclick = () => end(false);
}); };

function showCalls(r: Ev[]) {
  const rows: string[] = []; let n = 0, total = 0;
  r.forEach((e, i) => {
    if (e.k !== "request") return;
    const a = r.slice(i + 1).find((x) => x.k === "response" || x.k === "fail"), out: Json[] = a?.k === "response" ? a.body.output : [];
    const wire = a?.k === "response" ? a.wire : undefined;
    const used = a?.k === "response" ? a.body.usage?.total_tokens ?? 0 : 0; total += used;
    const got = a?.k === "fail" ? "refused" : out.filter((o) => o.type === "function_call").map((o) => `asks for ${o.name}`).join(", ") || (a ? "text" : "waiting");
    rows.push(`<details><summary><b>${++n}</b><span>sends ${e.body.input?.length ?? 0} item${e.body.input?.length === 1 ? "" : "s"}</span><span>${esc(got)}</span><span>${used.toLocaleString("en")} tokens</span></summary><h4>${wire ? "Your code sent" : "Request"}</h4><pre tabindex="0">${esc(pretty(e.body, 2000))}</pre><h4>${wire ? "Your code got" : "Response"}</h4><pre tabindex="0">${esc(a?.k === "response" ? pretty(a.body, 2000) : a?.k === "fail" ? a.text : "")}</pre>${wire ? `<h4>What went to ${find(saved.provider).name}</h4><pre tabindex="0">${esc(pretty(wire.sent, 2000))}</pre><h4>What came back</h4><pre tabindex="0">${esc(pretty(wire.got, 2000))}</pre>` : ""}</details>`);
  });
  $("#calls").innerHTML = rows.length ? `<p>${n} request${n > 1 ? "s" : ""}, ${total.toLocaleString("en")} tokens${saved.provider === "practice" ? " (estimated)" : ""}. Tokens are the pieces of words that models read, and what providers charge for.</p>${rows.join("")}` : `<p class="empty">Your code made no request.</p>`;
}

async function onRun() {
  if (busy) return stop?.();
  setBusy(true, "Starting...");
  const js = await compiled();
  if (js === undefined) { const t = $("#note").textContent!; setBusy(false, t); return; }
  film.pause(); tab("run"); view("run"); $("#console").innerHTML = ""; stage.start();
  setBusy(true, "Your code is running.");
  const tasks = $<HTMLTextAreaElement>("#task").value.split("\n").map((s) => s.trim()).filter(Boolean);
  const seen: Ev[] = [], mine = lesson;
  const job = run(js, { ...lesson.run, tasks: tasks.length ? tasks : lesson.run.tasks }, {
    provider: { id: saved.provider, key: keys[saved.provider] ?? "", model: saved.models[saved.provider] ?? "" }, ask,
    onEvent: (e) => {
      seen.push(e); stage.push(e); showCalls(seen);
      if (e.k === "log") $("#console").insertAdjacentHTML("beforeend", `<pre class="${e.level}">${esc(e.text.slice(0, 5000))}</pre>`);
    },
  });
  stop = job.stop;
  const r = await job.done;
  await stage.settled(); stage.end(); $("#ask").hidden = true;
  if (mine !== lesson) return setBusy(false);
  if (!$("#console").innerHTML) $("#console").innerHTML = `<p class="empty">Your code printed nothing.</p>`;
  setBusy(false, r.error ? r.error.replace(/^(?!You stopped|Stopped)/, "Stopped: ") : "Finished. Drag the slider to replay it.");
}

// ---- Check: the same code against the practice model, in several situations
function listChecks(state: (string | boolean | undefined)[] = []) {
  $("#checks").innerHTML = `<ul>${lesson.checks.map((c, i) => { const s = state[i]; return `<li class="${s === true ? "pass" : typeof s === "string" ? "fail" : ""}"><b>${s === true ? "Passed" : typeof s === "string" ? "Not yet" : "Open"}</b><span>${esc(c.label)}${typeof s === "string" ? `<em>${esc(s)}</em>` : ""}</span></li>`; }).join("")}</ul><p class="empty">Checks always use the practice model, so they cost nothing.</p>`;
}
async function onCheck() {
  if (busy) return;
  setBusy(true, "Checking...");
  const js = await compiled(), mine = lesson;
  if (js === undefined) { const t = $("#note").textContent!; setBusy(false, t); return; }
  film.pause(); tab("checks"); view("run");
  let halt = false; const state: (string | boolean)[] = [], cache = new Map<string, Promise<RunRecord>>();
  const sim = (s: object) => {
    const k = JSON.stringify(s);
    if (!cache.has(k)) { const job = run(js, s as any, { provider: { id: "practice", key: "", model: "fast" }, limit: 8000 }); stop = () => { halt = true; job.stop(); }; cache.set(k, job.done); }
    return cache.get(k)!;
  };
  for (const c of mine.checks) {
    if (halt || mine !== lesson) break;
    try { state.push(await c.test(sim)); } catch (e) { state.push((e as Error).message); }
    if (mine === lesson) listChecks(state);
  }
  if (mine !== lesson) return setBusy(false);
  const good = state.length === mine.checks.length && state.every((s) => s === true);
  if (good && !saved.done.includes(mine.id)) { saved.done.push(mine.id); save(); }
  steps(); next();
  setBusy(false, halt ? "Stopped." : good ? "All checks passed." : `${state.filter((s) => s === true).length} of ${mine.checks.length} passed.`);
}

$("#run").addEventListener("click", onRun);
$("#check").addEventListener("click", onCheck);
$("#hint").addEventListener("click", () => {
  if (hint < lesson.hints.length) $("#hints").insertAdjacentHTML("beforeend", `<li>${lesson.hints[hint++]}</li>`);
  if (hint >= lesson.hints.length) $("#hint").hidden = true; else $("#hint").textContent = "Another hint";
});
// Replacing code asks once more on the button itself, so one slip doesn't lose work.
for (const [id, which, sure] of [["#solution", "solution", "Replace my code?"], ["#reset", "start", "Lose my changes?"]] as const) {
  const b = $<HTMLButtonElement>(id); let armed = 0, label = "";
  const calm = () => { clearTimeout(armed); armed = 0; if (label) b.textContent = label; label = ""; };
  b.addEventListener("click", () => {
    const now = editor.code, target = codes[lesson.id][which], mine = now !== codes[lesson.id].start && now !== codes[lesson.id].solution;
    if (mine && !armed && now !== target) { label = b.textContent!; b.textContent = sure; armed = window.setTimeout(calm, 3500); return; }
    calm(); editor.open(lesson.id, target); if (which === "start") delete saved.code[lesson.id]; else saved.code[lesson.id] = target; save(); view("code");
  });
}
$("#copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(editor.code); note("Copied."); } catch { note("Copying is blocked here. Select the code and copy it by hand."); }
});

// ---- Pages
function go() {
  const m = /^#step-(\d\d)$/.exec(location.hash), l = m && lessons.find((x) => x.id === m[1]);
  $("#start").hidden = !!l; $("#lab").hidden = !l; document.body.classList.toggle("in-lab", !!l);
  if (!l) { film?.pause(); picked = saved.provider; steps(); welcome(); return; }
  editor ??= new Editor($("#editor"), (c) => { saved.code[lesson.id] = c; save(); }, onRun, (n) => { $("#problems").textContent = n ? `${n} type error${n > 1 ? "s" : ""}` : ""; });
  film ??= new Player($("#film"), true); stage ??= new Player($("#stage"), false);
  view("lesson"); open(l);
}
addEventListener("hashchange", go);
chip(); go();
findRoute().then((r) => { route = r; welcome(); if (r !== "none" && keys[picked]) $("#key-form").dispatchEvent(new Event("submit", { cancelable: true })); });
