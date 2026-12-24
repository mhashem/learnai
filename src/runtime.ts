// The "lab" module that learner code imports. It runs inside a Web Worker, next to the learner's code.
// It never sees the API key: callModel only sends a message to the page, and the page makes the real call.
import type { Ev, Json, WorldState } from "./types";

type Rpc = (kind: "model" | "ask", payload: any) => Promise<any>;

const RELEASES: Record<string, Json> = {
  "checkout-42": { previous: "checkout-41", deployed: "14:02", changes: "DB_POOL_SIZE 80 -> 20" },
  "checkout-41": { previous: "checkout-40", deployed: "yesterday", changes: "new receipt template" },
};

function logs(): string {
  const lines: string[] = [];
  for (let i = 0; i < 700; i++) {
    const s = String(i % 60).padStart(2, "0");
    lines.push(`14:${String(2 + Math.floor(i / 60)).padStart(2, "0")}:${s} INFO  request ${10400 + i} served in ${40 + ((i * 37) % 90)}ms`);
  }
  lines.push("14:13:58 WARN  waiting for a database connection, 20 of 20 in use", "14:14:03 FATAL no database connection after 5000ms, request dropped");
  return lines.join("\n");
}

export function createLab(post: (e: Ev) => void, rpc: Rpc) {
  const state: WorldState = { release: "checkout-42", errorRate: 18.2, pool: "20/20 in use" };
  const short = (v: unknown) => { const s = typeof v === "string" ? v : JSON.stringify(v); return s.length > 90 ? s.slice(0, 87) + "..." : s; };

  function act<T>(name: string, args: string, f: () => T): T {
    try {
      const r = f();
      post({ k: "world", name, args, ok: true, result: short(r), state: { ...state } });
      return r;
    } catch (e) {
      post({ k: "world", name, args, ok: false, result: (e as Error).message, state: { ...state } });
      throw e;
    }
  }

  const world = {
    status: async () => act("status", "", () => ({ ...state })),
    logs: async () => act("logs", "", logs),
    release: async (id: string) => act("release", String(id), () => {
      const r = RELEASES[id];
      if (!r) throw new Error(`Unknown release "${id}". Release ids look like checkout-41.`);
      return { id, ...r };
    }),
    rollback: async () => act("rollback", "", () => {
      if (state.release !== "checkout-42") throw new Error("Already rolled back.");
      Object.assign(state, { release: "checkout-41", errorRate: 0.4, pool: "31/80 in use" });
      return { nowRunning: state.release };
    }),
  };

  async function callModel(request: Json) {
    // Copy now: the learner may keep changing the same array while the call is in the air.
    const body = JSON.parse(JSON.stringify(request ?? {}));
    const response = await rpc("model", body);
    const output_text = (response.output ?? [])
      .filter((i: Json) => i.type === "message")
      .flatMap((i: Json) => i.content ?? [])
      .filter((c: Json) => c.type === "output_text")
      .map((c: Json) => c.text).join("");
    return { ...response, output_text };
  }

  const askHuman = (question: string): Promise<boolean> => rpc("ask", String(question));
  return { callModel, askHuman, world, state };
}
