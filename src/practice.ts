// The practice model: a small script that answers in the same shape as OpenAI's Responses API.
// It is not a language model. It follows a fixed plan, makes mistakes on request, costs nothing
// and gives the same answer every time, which is exactly what you want when testing a harness.
import type { Json, Quirks } from "./types";

export class ApiError extends Error {}

let n = 0;
const id = (p: string) => `${p}_${(++n).toString(36).padStart(4, "0")}`;
const say = (text: string): Json => ({ id: id("msg"), type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] });
const call = (name: string, args: Json): Json => ({ id: id("fc"), type: "function_call", call_id: id("call"), name, arguments: JSON.stringify(args), status: "completed" });
const textOf = (i: Json): string => typeof i.content === "string" ? i.content : (i.content ?? []).map((c: Json) => c.text ?? "").join("");

/** The same complaints the real API has, so that broken transcripts fail here too. */
function validate(req: Json) {
  if (!Array.isArray(req.input) && typeof req.input !== "string") throw new ApiError("400: 'input' is missing. It must be a list of items.");
  if (req.input.length === 0) throw new ApiError("400: 'input' is empty. Send at least one message.");
  if (typeof req.input === "string") req.input = [{ role: "user", content: req.input }];
  const calls = new Map<string, number>(), outs = new Set<string>();
  req.input.forEach((i: Json, at: number) => {
    if (!i || typeof i !== "object") throw new ApiError(`400: input[${at}] is not an item.`);
    if (i.type === "function_call") calls.set(i.call_id, at);
    else if (i.type === "function_call_output") {
      if (!calls.has(i.call_id)) throw new ApiError(`400: input[${at}] answers call "${i.call_id}", but that function_call is not in the input before it.`);
      if (typeof i.output !== "string") throw new ApiError(`400: input[${at}].output must be a string. Use JSON.stringify.`);
      outs.add(i.call_id);
    } else if (!i.role && i.type !== "reasoning") throw new ApiError(`400: input[${at}] has neither a role nor a known type.`);
    else if (i.role && i.content == null) throw new ApiError(`400: input[${at}] has no content.`);
  });
  for (const c of calls.keys()) if (!outs.has(c)) throw new ApiError(`400: No tool output found for function call ${c}.`);
  for (const t of req.tools ?? []) if (t.type !== "function" || !t.name || !t.parameters) throw new ApiError(`400: every tool needs type "function", a name and parameters.`);
}

export function practice(request: Json, q: Quirks = {}): Json {
  const req = JSON.parse(JSON.stringify(request));
  validate(req);
  const output = think(req, q);
  const size = (v: unknown) => Math.ceil(JSON.stringify(v ?? "").length / 4);
  const input_tokens = size(req.input) + size(req.tools) + size(req.instructions), output_tokens = size(output);
  return { id: id("resp"), object: "response", status: "completed", model: "practice", output, usage: { input_tokens, output_tokens, total_tokens: input_tokens + output_tokens } };
}

function think(req: Json, q: Quirks): Json[] {
  const items: Json[] = req.input, tools: Json[] = req.tools ?? [];
  const everything = JSON.stringify(items);
  const users = items.map((i, at) => ({ i, at })).filter((x) => x.i.role === "user");
  const last = users.length ? textOf(users[users.length - 1].i) : "";
  const knowsChange = everything.includes("DB_POOL_SIZE");

  if (/summar/i.test(last) || /summar/i.test(req.instructions ?? "")) {
    return [say("Goal: explain the checkout errors. Facts: release checkout-42 changed DB_POOL_SIZE from 80 to 20, errors rose to 18.2%, and every database connection is in use. Previous release: checkout-41. Open: whether to roll back.")];
  }
  if (/what is my service called/i.test(last)) {
    const m = /service is called (\w+)/i.exec(everything);
    return [say(m ? `Your service is called ${m[1]}.` : "I don't know. You haven't told me what your service is called.")];
  }
  if (/service is called/i.test(last)) return [say("Got it. How can I help with it?")];
  if (/which setting/i.test(last) && knowsChange) return [say("The release changed DB_POOL_SIZE, from 80 to 20.")];

  // Only look at work done since the task started. A rejection is part of the same task.
  const start = [...users].reverse().find((x) => !/^reject/i.test(textOf(x.i)))?.at ?? 0;
  const done: { name: string; out: string }[] = [];
  for (const i of items.slice(start)) if (i.type === "function_call") {
    done.push({ name: i.name, out: items.find((o) => o.type === "function_call_output" && o.call_id === i.call_id)?.output ?? "" });
  }
  const tool = (re: RegExp) => tools.find((t) => re.test(t.name));
  const tried = (t?: Json) => done.filter((d) => t && d.name === t.name);
  const [status, release, log, roll] = [tool(/status/i), tool(/release/i), tool(/log/i), tool(/roll/i)];

  if (!tools.length) return [say("I can't see your systems, so this is a guess: a recent deployment may have broken something. Check what changed.")];
  if (q.endless) return [call((status ?? tools[0]).name, {})];
  if (status && !tried(status).length) return q.ghostTool ? [call(status.name, {}), call("search_traces", { query: "checkout" })] : [call(status.name, {})];
  if (release) {
    const t = tried(release), key = Object.keys(release.parameters?.properties ?? { id: 1 })[0] ?? "id";
    if (!t.some((d) => d.out.includes("DB_POOL_SIZE")) && t.length < 3) return [call(release.name, { [key]: q.wrongId && !t.length ? "checkout" : "checkout-42" })];
  }
  if (log && !tried(log).length) return [call(log.name, {})];
  if (roll && !tried(roll).length) return [call(roll.name, {})];

  const other = tools.find((t) => ![status, release, log, roll].includes(t) && !tried(t).length);
  if (other) {
    const args: Json = {};
    for (const [k, p] of Object.entries<Json>(other.parameters?.properties ?? {})) args[k] = p.enum?.[0] ?? (p.type === "number" || p.type === "integer" ? 1 : p.type === "boolean" ? true : p.type === "array" ? [] : "example");
    return [call(other.name, args)];
  }

  const out: string[] = [];
  if (knowsChange) out.push("Release checkout-42 cut the database pool from 80 to 20 connections, and all 20 are in use.");
  else if (everything.includes("18.2")) out.push("Checkout is failing on 18.2% of requests, and every database connection is in use. I can't see what caused it.");
  if (log) out.push(tried(log).some((d) => d.out.includes("FATAL")) ? "The log confirms it: requests are dropped with no database connection." : "The log I got ends before the failure, so it doesn't help.");
  if (roll) out.push(tried(roll).some((d) => d.out.includes("nowRunning")) ? "I rolled back to checkout-41." : "I recommend rolling back to checkout-41, but someone has to approve it.");
  if (!out.length) out.push(`I used ${done.map((d) => d.name).join(", ")}. The last result was: ${(done[done.length - 1]?.out ?? "").slice(0, 120)}`);
  if (/EVIDENCE/.test(req.instructions ?? "")) {
    const real = [...new Set(done.filter((d) => !/^(error|blocked)/i.test(d.out)).map((d) => d.name))];
    const lie = q.invent === "always" || (q.invent === "once" && !/^reject/i.test(last));
    out.push(`\nEVIDENCE: ${(lie ? [real[0], "search_traces"] : real).filter(Boolean).join(", ")}`);
  }
  return [say(out.join(" ").replace(" \n", "\n"))];
}
