import { practice, ApiError } from "./practice";
import { toAnthropic, fromAnthropic } from "./anthropic";
import type { Json, Quirks } from "./types";

export interface Provider { id: string; name: string; about: string; ready: boolean; real?: { host: string; hint: string; small: RegExp; note?: string } }

/** The list on the first page. A new provider also needs a branch in ask, listModels and callProvider, and its address in server.mjs. */
export const providers: Provider[] = [
  { id: "practice", name: "Practice model", about: "A script that answers like a model. Free, instant, no key. It makes mistakes on purpose, so you have something to defend against.", ready: true },
  { id: "openai", name: "OpenAI", about: "A real GPT model, with your own API key. OpenAI bills you for what you use.", ready: true, real: { host: "https://api.openai.com/v1", hint: "sk-...", small: /luna|mini|nano/ } },
  { id: "anthropic", name: "Anthropic", about: "A real Claude model, with your own API key. Anthropic bills you for what you use.", ready: true, real: { host: "https://api.anthropic.com/v1", hint: "sk-ant-...", small: /haiku/, note: "Your code stays the same. The page translates each call to Anthropic's format, and shows both under Calls." } },
  { id: "google", name: "Google Gemini", about: "Not supported yet.", ready: false },
  { id: "ollama", name: "Ollama, on your machine", about: "Not supported yet.", ready: false },
];
export const find = (id: string) => providers.find((p) => p.id === id)!;

/** How this page can reach a provider: through the small local server, directly, or not at all. */
export type Route = "relay" | "direct" | "none";
let route: Route | undefined;
export async function findRoute(): Promise<Route> {
  if (route) return route;
  try {
    const r = await fetch("relay/health", { cache: "no-store" });
    if (r.ok && (await r.json()).relay) return (route = "relay");
  } catch { /* no local server */ }
  // Pages hosted on claude.ai may not talk to other sites.
  return (route = /claude/i.test(location.hostname) || location.origin === "null" ? "none" : "direct");
}

async function ask(id: string, path: string, key: string, body?: Json, signal?: AbortSignal): Promise<Json> {
  const { name, real } = find(id);
  const headers: Record<string, string> = id === "anthropic"
    ? { "x-api-key": key, "anthropic-version": "2023-06-01", ...(route === "direct" ? { "anthropic-dangerous-direct-browser-access": "true" } : {}) }
    : { Authorization: `Bearer ${key}` };
  if (body) headers["Content-Type"] = "application/json";
  let r: Response;
  try {
    r = await fetch(`${route === "relay" ? `relay/${id}` : real!.host}/${path}`, { method: body ? "POST" : "GET", headers, body: body && JSON.stringify(body), signal });
  } catch {
    if (signal?.aborted) throw new Error("Stopped.");
    throw new ApiError(route === "relay" ? "The local server didn't answer. Is it still running?" : `The browser couldn't reach ${name}. Run this site with its own local server (node server.mjs), which passes the calls on.`);
  }
  const data = await r.json().catch(() => ({}));
  if (r.ok) return data;
  const said = data?.error?.message ? ` ${name} says: ${data.error.message}` : "";
  const why: Record<number, string> = { 401: `${name} doesn't accept this key.`, 403: "This key isn't allowed to do that.", 404: "This model isn't available to your key.", 429: `${name} refused: too many requests, or no credit left.`, 502: `The local server couldn't reach ${name}.`, 529: `${name} is overloaded right now. Try again in a minute.` };
  throw new ApiError(`${r.status}: ${why[r.status] ?? `${name} returned an error.`}${said}`);
}

/** Models that answer with text and can use tools. Everything else in the account is left out. */
export async function listModels(id: string, key: string): Promise<string[]> {
  const data = await ask(id, id === "anthropic" ? "models?limit=100" : "models", key);
  const ids: string[] = (data.data ?? []).map((m: Json) => m.id);
  if (id === "anthropic") return ids.filter((x) => /^claude-/.test(x)); // newest first
  return ids.filter((x) => /^(gpt-[4-9]|o[1-9])/.test(x) && !/audio|image|realtime|tts|transcribe|search|embed|codex|instruct|chat|live|cyber|deep-research|oss|\d{4}-\d{2}-\d{2}/.test(x))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
}

/** The learner's request plus the fields the page adds. */
export function wireBody(id: string, request: Json, model: string): Json {
  const body: Json = { model, ...request };
  if (id !== "anthropic") body.store = false;
  if (id === "openai" && /^(gpt-[5-9]|o\d)/.test(model)) body.include = ["reasoning.encrypted_content"];
  return body;
}

/** `wire` is given when what went over the network differs from what the learner's code sent and got. */
export async function callProvider(p: { id: string; key: string; model: string }, body: Json, quirks: Quirks, signal?: AbortSignal): Promise<{ answer: Json; wire?: { sent: Json; got: Json } }> {
  if (p.id === "openai") return { answer: await ask("openai", "responses", p.key, body, signal) };
  if (p.id === "anthropic") {
    const sent = toAnthropic(body, p.model), got = await ask("anthropic", "messages", p.key, sent, signal);
    if (got.stop_reason === "refusal") throw new ApiError("Claude declined to answer this request.");
    if (got.stop_reason === "max_tokens") throw new ApiError(`Claude's answer was cut off at ${sent.max_tokens} tokens.`);
    return { answer: fromAnthropic(got, sent), wire: { sent, got } };
  }
  await new Promise((r) => setTimeout(r, p.model === "fast" ? 0 : 450));
  return { answer: practice(body, quirks) };
}
