// Runs the learner's JavaScript in its own Web Worker and answers its calls.
import RUNTIME from "runtime:source";
import { callProvider, wireBody } from "./provider";
import type { Ev, Json, RunRecord, Scenario } from "./types";

const MAX_CALLS = 30;
const BOOT = `
const __wait = new Map(); let __id = 0;
const __post = (e) => postMessage({ t: "ev", e });
const __rpc = (kind, payload) => new Promise((ok, no) => { __wait.set(++__id, { ok, no }); postMessage({ t: "rpc", id: __id, kind, payload }); });
const __lab = LabRuntime.createLab(__post, __rpc);
const __show = (v) => { if (typeof v === "string") return v; if (v instanceof Error) return v.message; try { return JSON.stringify(v, null, 2) ?? String(v); } catch { return String(v); } };
for (const level of ["log", "info", "warn", "error"]) console[level] = (...a) => __post({ k: "log", level, text: a.map(__show).join(" ") });
addEventListener("unhandledrejection", (e) => { e.preventDefault(); __post({ k: "log", level: "error", text: "An error nobody waited for (is an await missing?): " + (e.reason?.message ?? e.reason) }); });
const module = { exports: {} }, exports = module.exports;
const require = (name) => { if (name === "lab") return __lab; throw new Error('Only "lab" can be imported here, not "' + name + '".'); };
onmessage = async ({ data }) => {
  if (data.t === "reply") { const w = __wait.get(data.id); __wait.delete(data.id); data.ok ? w.ok(data.value) : w.no(new Error(data.value)); return; }
  const answers = []; let error;
  try {
    if (__fault) throw __fault;
    if (typeof module.exports.agent !== "function") throw new Error('Your file has to export a function called "agent".');
    for (const text of data.tasks) {
      __post({ k: "task", text });
      const a = await module.exports.agent(text), s = a === undefined ? "(your agent returned nothing)" : a === "" ? "(your agent returned an empty text)" : __show(a);
      answers.push(s); __post({ k: "answer", text: s });
    }
  } catch (e) { error = e?.message ?? String(e); __post({ k: "crash", text: error }); }
  postMessage({ t: "end", answers, error, world: { ...__lab.state } });
};
let __fault;
`;

export interface RunOptions {
  provider: { id: string; key: string; model: string };
  onEvent?(e: Ev): void;
  ask?(question: string): Promise<boolean>;
  /** Give up after this many milliseconds. Leave out for runs a person is watching. */
  limit?: number;
}

export function run(js: string, s: Scenario, o: RunOptions): { done: Promise<RunRecord>; stop(): void } {
  const url = URL.createObjectURL(new Blob([RUNTIME, BOOT, "try {(function (module, exports, require) {", js, "\n})(module, exports, require);} catch (e) { __fault = e; }"], { type: "text/javascript" }));
  const worker = new Worker(url), abort = new AbortController(), events: Ev[] = [];
  let finish!: (r: RunRecord) => void, calls = 0, over = false, timer: ReturnType<typeof setTimeout> | undefined;
  const done = new Promise<RunRecord>((r) => (finish = r));
  const emit = (e: Ev) => { if (over) return; events.push(e); o.onEvent?.(e); };
  const close = (r: Omit<RunRecord, "events">) => { if (over) return; over = true; clearTimeout(timer); abort.abort(); worker.terminate(); URL.revokeObjectURL(url); finish({ events, ...r }); };
  const fail = (text: string) => { emit({ k: "crash", text }); close({ answers: [], error: text, world: { release: "checkout-42", errorRate: 18.2, pool: "20/20 in use" } }); };

  worker.onerror = (e) => { e.preventDefault(); fail(e.message || "The code could not start."); };
  worker.onmessage = async ({ data }) => {
    if (data.t === "ev") return emit(data.e);
    if (data.t === "end") return close(data);
    const reply = (ok: boolean, value: unknown) => { if (!over) worker.postMessage({ t: "reply", id: data.id, ok, value }); };
    try {
      if (data.kind === "ask") {
        emit({ k: "ask", question: data.payload });
        const ok = o.ask ? await o.ask(data.payload) : !!s.approve;
        emit({ k: "decided", ok, question: data.payload });
        return reply(true, ok);
      }
      if (++calls > MAX_CALLS) throw new Error(`Stopped: ${MAX_CALLS} model calls in one run.`);
      const body = wireBody(o.provider.id, data.payload as Json, o.provider.id === "practice" ? "practice" : o.provider.model);
      emit({ k: "request", body });
      const { answer, wire } = await callProvider(o.provider, body, s.quirks ?? {}, abort.signal);
      emit({ k: "response", body: answer, ...(wire ? { wire } : {}) });
      reply(true, answer);
    } catch (e) {
      const text = (e as Error).message;
      if (data.kind === "model") emit({ k: "fail", text });
      reply(false, text);
    }
  };
  if (o.limit) timer = setTimeout(() => fail("This took too long. Is there a loop that never ends?"), o.limit);
  worker.postMessage({ t: "run", tasks: s.tasks });
  return { done, stop: () => fail("You stopped the run.") };
}
