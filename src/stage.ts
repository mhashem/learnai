// The stage: one picture of the harness, the model and production, drawn from a list of events.
// The same player shows the recorded lesson films and the learner's own runs.
import { brain } from "./brain";
import type { Ev, Json, WorldState } from "./types";

export type Shot = (Ev | { k: "reset" }) & { cap?: string };
const NORMAL: WorldState = { release: "checkout-42", errorRate: 18.2, pool: "20/20 in use" };
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const clip = (s: string, n: number) => (s = s.replace(/\s+/g, " ").trim(), s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const ease = (t: number) => (t = Math.max(0, Math.min(1, t)), t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const say = (i: Json): string => typeof i.content === "string" ? i.content : (i.content ?? []).map((c: Json) => c.text ?? "").join(" ");

interface View {
  items: Json[]; fresh: number; tools: number; world: WorldState;
  card?: { who: string; text: string; dark?: boolean };
  packet?: { lane: "model" | "world"; at: number; text: string; bad?: boolean };
  thinking?: number; gate?: "asking" | "open" | "shut"; doc?: { title: string; text: string };
}

function wrap(text: string, n: number, max: number): string[] {
  const out: string[] = []; let line = "";
  for (const w of text.replace(/\s+/g, " ").trim().split(" ")) {
    if ((line + " " + w).trim().length > n) { out.push(line); line = w; } else line = (line + " " + w).trim();
  }
  out.push(line);
  return out.length > max ? [...out.slice(0, max - 1), clip(out.slice(max - 1).join(" "), n)] : out;
}

function chip(i: Json): [string, string] {
  if (i.type === "function_call") return ["asks", `${i.name}(${i.arguments === "{}" ? "" : i.arguments})`];
  if (i.type === "function_call_output") return ["result", i.output];
  if (i.type === "reasoning") return ["notes", "the model's private notes"];
  return [i.role === "assistant" ? "model" : i.role, say(i)];
}

/** JSON for reading: long texts are shortened, and say so. */
export function pretty(v: unknown, max = 220): string {
  return JSON.stringify(v, (_k, x) => (typeof x === "string" && x.length > max ? `${x.slice(0, max)}… (${x.length.toLocaleString("en")} characters)` : x), 2);
}

function docOf(e: Shot, n: number): View["doc"] {
  if (e.k === "request") return { title: `Request ${n}: harness to model`, text: pretty(e.body) };
  if (e.k === "response") return { title: `Response ${n}: model to harness`, text: pretty({ output: e.body.output, usage: e.body.usage }) };
  if (e.k === "world") return { title: "Your code runs a function", text: `await world.${e.name}(${e.args ? JSON.stringify(e.args) : ""})\n\n${e.ok ? "returns" : "throws"}\n${e.result}` };
  if (e.k === "task") return { title: "The page calls your agent", text: `await agent(\n  ${JSON.stringify(e.text)}\n)` };
  if (e.k === "ask" || e.k === "decided") return { title: "Your code asks a person", text: `await askHuman(\n  ${JSON.stringify(e.question)}\n)${e.k === "decided" ? `\n\nreturns\n${e.ok}` : ""}` };
  if (e.k === "crash" || e.k === "fail") return { title: e.k === "fail" ? "The provider refused" : "Your code stopped", text: e.text };
  return undefined;
}

/** What the stage looks like at event `at`, `p` of the way through it (0 to 1). */
function viewAt(shots: Shot[], at: number, p: number): View {
  const v: View = { items: [], fresh: 0, tools: 0, world: NORMAL };
  let n = 0;
  for (let k = 0; k <= at && k < shots.length; k++) {
    const e = shots[k], now = k === at, q = now ? p : 1;
    v.packet = undefined; v.thinking = undefined; v.fresh = 0;
    if (e.k !== "log") v.card = undefined;
    if (e.k === "reset") { Object.assign(v, { items: [], tools: 0, world: NORMAL, gate: undefined, doc: undefined }); n = 0; continue; }
    if (e.k === "request") n++;
    v.doc = docOf(e, n) ?? v.doc;
    switch (e.k) {
      case "task": v.card = { who: "You ask", text: e.text }; break;
      case "request": {
        const old = v.items.length;
        v.items = e.body.input ?? []; v.tools = e.body.tools?.length ?? 0;
        v.fresh = Math.max(0, v.items.length - old) || v.items.length;
        if (now) { v.packet = q > 0.35 ? { lane: "model", at: ease((q - 0.35) / 0.65), text: `${v.items.length} item${v.items.length === 1 ? "" : "s"}` } : undefined; }
        if (now && q >= 1) { v.packet = undefined; v.thinking = 1; }
        break;
      }
      case "response": {
        const calls = (e.body.output ?? []).filter((o: Json) => o.type === "function_call");
        if (now) {
          v.packet = { lane: "model", at: 1 - ease(q / 0.7), text: calls.length > 1 ? `${calls.length} calls` : calls.length ? clip(calls[0].name, 15) : "text" };
          if (q >= 0.98) v.packet.at = 0;
        }
        break;
      }
      case "world":
        if (now) v.packet = q < 0.45 ? { lane: "world", at: ease(q / 0.45), text: e.name } : { lane: "world", at: 1 - ease((q - 0.45) / 0.45), text: e.ok ? "result" : "error", bad: !e.ok };
        if (q > 0.45) v.world = e.state;
        break;
      case "ask": v.gate = "asking"; if (now) v.packet = { lane: "world", at: 0.08 * ease(q), text: "wait" }; break;
      case "decided": v.gate = e.ok ? "open" : "shut"; if (now && !e.ok) v.packet = { lane: "world", at: 0.08 * (1 - ease(q)), text: "blocked", bad: true }; break;
      case "answer": v.card = { who: "It answers", text: e.text }; break;
      case "fail": v.card = { who: "The provider refused", text: e.text, dark: true }; break;
      case "crash": v.card = { who: "Your code stopped", text: e.text, dark: true }; break;
    }
  }
  return v;
}

const F = `font-family="Archivo,sans-serif"`;
function draw(v: View, t: number): string {
  const o: string[] = [];
  const lines = (x0: number, x1: number, y: number) => [-2, -1, 0, 1, 2].map((k) => `<path d="M${x0} ${y + k * 9}H${x1}" stroke="var(--line)" stroke-width="3"/>`).join("");
  o.push(lines(296, 474, 88), lines(296, 402, 292));
  // model
  if (v.thinking) o.push(`<circle cx="540" cy="88" r="${(76 + 4 * Math.sin(t * 5)).toFixed(1)}" fill="none" stroke="var(--hot)" stroke-width="2.5"/>`);
  o.push(`${brain(540, 88, 66)}<text x="540" y="184" text-anchor="middle" font-size="19" font-weight="700" fill="var(--ink)">Model (LLM)</text>`);
  // production
  const w = v.world, well = w.errorRate < 1;
  o.push(`<rect x="400" y="222" width="212" height="122" rx="10" fill="var(--bg)" stroke="var(--ink)" stroke-width="2"/>`,
    `<text x="414" y="249" font-size="16" font-weight="700" fill="var(--ink)">Production: checkout</text>`,
    `<text x="414" y="296" font-size="16" fill="var(--ink)"><tspan font-size="38" font-weight="700" letter-spacing="-1" fill="${well ? "var(--good)" : "var(--bad)"}">${w.errorRate}%</tspan><tspan dx="8">errors</tspan></text>`,
    `<text x="414" y="327" font-size="15" fill="var(--ink)">${esc(w.release)}, pool ${esc(w.pool.split(" ")[0])}</text>`);
  // harness
  o.push(`<rect x="8" y="12" width="290" height="332" rx="12" fill="var(--panel)"/><text x="22" y="42" font-size="19" font-weight="700" fill="#fff">Your harness</text>`,
    `<text x="284" y="41" text-anchor="end" font-size="15" fill="#fff">${v.items.length ? `${v.items.length} item${v.items.length > 1 ? "s" : ""}` : ""}${v.tools ? `, ${v.tools} tool${v.tools > 1 ? "s" : ""}` : ""}</text>`);
  const room = v.card ? 3 : 7, hide = v.items.length > room ? v.items.length - room + 1 : 0;
  let y = 58;
  if (hide) { o.push(`<text x="28" y="${y + 21}" font-size="15" fill="#fff">${hide} earlier item${hide > 1 ? "s" : ""}</text>`); y += 40; }
  v.items.slice(hide).forEach((i, k) => {
    const [tag, text] = chip(i), fresh = k + hide >= v.items.length - v.fresh;
    o.push(`<rect x="18" y="${y}" width="270" height="33" rx="7" fill="#fff"${fresh ? ` stroke="#c8ff2e" stroke-width="3"` : ""}/><text x="27" y="${y + 22}" font-size="15" font-weight="700" fill="${tag === "asks" || tag === "model" ? "#c93a0c" : "#1f3fd0"}">${esc(tag)}</text><text x="82" y="${y + 22}" font-size="15" fill="#12141c">${esc(clip(text, 26))}</text>`);
    y += 40;
  });
  if (v.card) {
    const l = wrap(v.card.text, 33, 5), h = 36 + l.length * 19, y0 = 334 - h, [bg, fg] = v.card.dark ? ["#12141c", "#fff"] : ["#fff", "#12141c"];
    o.push(`<rect x="18" y="${y0}" width="270" height="${h}" rx="7" fill="${bg}"/><text x="29" y="${y0 + 22}" font-size="15" font-weight="700" fill="${v.card.dark ? "#ff8a63" : "#1f3fd0"}">${esc(v.card.who)}</text>`,
      ...l.map((s, k) => `<text x="29" y="${y0 + 43 + k * 19}" font-size="15" fill="${fg}">${esc(s)}</text>`));
  }
  // gate
  if (v.gate) {
    const open = v.gate === "open", [y1, h1, y2, h2] = open ? [216, 44, 324, 20] : [240, 52, 292, 52];
    o.push(`<rect x="342" y="${y1}" width="15" height="${h1}" rx="4" fill="var(--ink)"/><rect x="342" y="${y2}" width="15" height="${h2}" rx="4" fill="var(--ink)"/>`,
      `<text x="349" y="${open ? 206 : 226}" text-anchor="middle" font-size="17" font-weight="700" fill="var(--ink)">${v.gate === "asking" ? "Allow it?" : v.gate === "open" ? "Yes" : "No"}</text>`);
  }
  if (v.packet) {
    const { lane, at, text, bad } = v.packet, wd = Math.max(74, text.length * 8.8 + 26);
    const [a, b, py] = lane === "model" ? [268, 480 - wd, 88] : [268 - Math.max(0, wd - 74), 408, 292], x = a + (b - a) * at;
    o.push(`<rect x="${x.toFixed(1)}" y="${py - 18}" width="${wd}" height="36" rx="8" fill="${bad ? "#12141c" : "#fff"}" stroke="#12141c" stroke-width="2"/><text x="${(x + wd / 2).toFixed(1)}" y="${py + 5}" text-anchor="middle" font-size="16" font-weight="600" fill="${bad ? "#fff" : "#12141c"}">${esc(text)}</text>`);
  }
  return `<g ${F}>${o.join("")}</g>`;
}

const paint = (s: string) => esc(s).replace(/&quot;(.*?)&quot;(\s*:)?/g, (_m, a, c) => (c ? `<i>"${a}"</i>${c}` : `<b>"${a}"</b>`));

/** Seconds an event stays on the stage. Films wait for the reader; runs move along. */
const filmTime = (e: Shot) => (e.k === "reset" ? 1.4 : 0) + Math.max(2.6, Math.min(9, 1.3 + (e.cap ?? "").split(" ").length * 0.3));
const runTime = (e: Shot) => ({ request: 1.1, response: 1.0, world: 1.3, task: 0.8, ask: 0.6, decided: 0.9, answer: 0.5, crash: 0.5, fail: 0.5, log: 0, reset: 0 })[e.k];

export class Player {
  private shots: Shot[] = []; private ends: number[] = []; private t = 0; private playing = false; private lastTick = 0; private live = false; private key = "";
  private $ = <T extends Element>(s: string) => this.root.querySelector(s) as T;
  private waiting?: () => void;
  private calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(private root: HTMLElement, private film: boolean) {
    root.classList.add("player");
    root.innerHTML = `<div class="scene"><svg viewBox="0 0 620 356" role="img" aria-label="Your harness on the left, the model top right, production bottom right"></svg></div>
      <div class="doc"><p></p><pre tabindex="0"></pre></div>${film ? `<p class="cap" aria-live="polite"></p>` : ""}
      <div class="bar"><button data-a="play" class="play"></button><button data-a="back" aria-label="Previous moment">‹</button><button data-a="next" aria-label="Next moment">›</button><input type="range" min="0" value="0" step="0.01" aria-label="Position"><span></span></div>`;
    root.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-a]")?.dataset.a;
      if (a === "play") this.playing ? this.pause() : this.play();
      if (a === "back" || a === "next") this.step(a === "next" ? 1 : -1);
    });
    this.$<HTMLInputElement>("input").addEventListener("input", (e) => { const to = +(e.target as HTMLInputElement).value; this.pause(); this.t = to; this.render(); });
    this.render();
  }
  private dur = (e: Shot) => (this.film ? filmTime(e) : this.calm ? 0.02 : runTime(e));
  private total = () => this.ends[this.ends.length - 1] ?? 0;
  private index() { const i = this.ends.findIndex((x) => this.t < x - 1e-6); return i < 0 ? this.shots.length - 1 : i; }

  load(shots: Shot[], play: boolean) { this.shots = []; this.ends = []; this.t = 0; this.live = false; this.playing = false; shots.forEach((s) => this.add(s)); this.render(); if (play) this.play(); }
  /** Starts an empty stage that events are pushed onto while the code runs. */
  start() { this.load([], false); this.live = true; this.playing = true; this.lastTick = performance.now(); requestAnimationFrame(this.tick); }
  private add(s: Shot) { this.shots.push(s); this.ends.push(this.total() + this.dur(s)); }
  push(s: Shot) { this.add(s); }
  /** Resolves when the picture has caught up with the events, or when the viewer paused it. */
  settled() { return new Promise<void>((r) => { if (!this.playing || document.hidden) r(); else this.waiting = r; }); }
  private wake() { const w = this.waiting; this.waiting = undefined; w?.(); }
  end() { this.live = false; }
  play() { if (this.t >= this.total() - 0.01) this.t = 0; this.playing = true; this.lastTick = performance.now(); requestAnimationFrame(this.tick); this.render(); }
  pause() { this.playing = false; this.render(); this.wake(); }
  step(d: number) {
    this.pause();
    const i = Math.max(0, Math.min(this.shots.length - 1, this.index() + d));
    this.t = (this.ends[i] ?? 0) - this.dur(this.shots[i] ?? { k: "reset" }) * 0.02; this.render();
  }
  private tick = (now: number) => {
    if (!this.playing) return;
    this.t = Math.min(this.total(), this.t + Math.min(0.1, (now - this.lastTick) / 1000)); this.lastTick = now;
    if (!this.live && this.t >= this.total()) { this.playing = false; this.render(); this.wake(); return; }
    if (this.t >= this.total()) this.wake();
    this.render(); requestAnimationFrame(this.tick);
  };
  private render() {
    const n = this.shots.length, i = this.index(), e = this.shots[i];
    const from = i > 0 ? this.ends[i - 1] : 0, p = e && this.calm ? 1 : e ? Math.min(1, (this.t - from) / (this.dur(e) * (this.film ? 0.62 : 1) || 1)) : 0;
    const v = e ? viewAt(this.shots, i, p) : viewAt([], 0, 0);
    if (e?.k === "request" && this.live && p >= 1) v.thinking = 1;
    this.$("svg").innerHTML = draw(v, performance.now() / 1000);
    const text = v.doc?.text.split("\n") ?? [], fresh = e && docOf(e, 0) !== undefined;
    const shown = fresh ? Math.ceil(text.length * Math.min(1, p / 0.6)) : text.length, key = `${i}/${n}/${shown}/${v.doc?.title}`;
    if (key !== this.key) {
      this.key = key;
      const pre = this.$<HTMLElement>("pre");
      this.$(".doc p").textContent = v.doc?.title ?? "Nothing sent yet";
      pre.innerHTML = paint(text.slice(0, shown).join("\n"));
      if (this.playing && fresh && shown < text.length) pre.scrollTop = pre.scrollHeight;
      else if (shown === text.length && fresh && e?.k === "request") pre.scrollTop = pre.scrollHeight;
      else if (fresh && shown <= 1) pre.scrollTop = 0;
      const cap = this.root.querySelector(".cap");
      if (cap && cap.textContent !== (e?.cap ?? "")) cap.textContent = e?.cap ?? "";
    }
    const b = this.$<HTMLButtonElement>(".play"), done = !this.playing && n > 0 && this.t >= this.total() - 0.01;
    const label = this.playing ? "Pause" : done ? "Watch again" : "Play";
    if (b.textContent !== label) b.textContent = label;
    const r = this.$<HTMLInputElement>("input"); r.max = String(this.total() || 1); r.value = String(this.t);
    this.$(".bar span").textContent = n ? `${i + 1} of ${n}` : "";
  }
}
