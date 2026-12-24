export type Json = Record<string, any>;

/** Everything that happens in a run, in order. The stage, the call list and the checks all read this. */
export type Ev =
  | { k: "task"; text: string }
  | { k: "request"; body: Json }
  | { k: "response"; body: Json; wire?: { sent: Json; got: Json } }
  | { k: "fail"; text: string }
  | { k: "ask"; question: string }
  | { k: "decided"; ok: boolean; question: string }
  | { k: "world"; name: string; args: string; ok: boolean; result: string; state: WorldState }
  | { k: "log"; level: string; text: string }
  | { k: "answer"; text: string }
  | { k: "crash"; text: string };

export interface WorldState { release: string; errorRate: number; pool: string }

/** Habits of the practice model. Lessons switch them on so there is something to defend against. */
export interface Quirks { wrongId?: boolean; ghostTool?: boolean; endless?: boolean; invent?: "once" | "always" }

export interface Scenario { tasks: string[]; quirks?: Quirks; approve?: boolean }
export interface RunRecord { events: Ev[]; answers: string[]; world: WorldState; error?: string }
