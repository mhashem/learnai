// Lets the same learner code run on Claude. The lessons use the shape of OpenAI's Responses API;
// these two functions translate a request to Anthropic's Messages API and the answer back.
import type { Json } from "./types";

const blocks = (content: Json): Json[] =>
  (typeof content === "string" ? [content] : (content ?? []).map((c: Json) => c.text ?? "")).filter((t: string) => t.trim()).map((text: string) => ({ type: "text", text }));

// Claude signs its thinking for the exact conversation it belongs to. We remember that conversation,
// so that thinking is sent back only while everything before it is unchanged. Otherwise it is left out,
// which the API accepts. (Step 10 replaces the transcript, for example.)
const writtenFor = new Map<string, string>();
const seal = (b: Json) => b.signature ?? b.data;
const before = (r: Json, messages: Json[]) => JSON.stringify([r.system, r.tools, messages]);

export function toAnthropic(request: Json, model: string): Json {
  const items: Json[] = typeof request.input === "string" ? [{ role: "user", content: request.input }] : request.input ?? [];
  const orders = [request.instructions, ...items.filter((i) => i.role === "system" || i.role === "developer").flatMap((i) => blocks(i.content).map((b) => b.text))].filter(Boolean);
  const body: Json = { model, max_tokens: 16000 };
  if (orders.length) body.system = orders.join("\n\n");
  if (request.tools?.length) body.tools = request.tools.map((t: Json) => ({ name: t.name, description: t.description, input_schema: t.parameters, ...(t.strict ? { strict: true } : {}) }));
  else {
    // A transcript with tool calls needs its tools defined, even when Claude may not use them.
    const used = [...new Set(items.filter((i) => i.type === "function_call").map((i) => i.name))];
    if (used.length) { body.tools = used.map((name) => ({ name, description: "Used earlier in this conversation.", input_schema: { type: "object" } })); body.tool_choice = { type: "none" }; }
  }

  const messages: Json[] = [];
  const add = (role: string, block: Json) => {
    const last = messages[messages.length - 1];
    if (last?.role !== role) messages.push({ role, content: [block] });
    else if (block.type === "tool_result") last.content.splice(last.content.filter((b: Json) => b.type === "tool_result").length, 0, block); // results come first
    else last.content.push(block);
  };
  for (const i of items) {
    if (i.type === "function_call") {
      let input: Json = {}; try { input = JSON.parse(i.arguments || "{}"); } catch { /* Claude sees an empty input */ }
      add("assistant", { type: "tool_use", id: i.call_id, name: i.name, input });
    } else if (i.type === "function_call_output") add("user", { type: "tool_result", tool_use_id: i.call_id, content: i.output });
    else if (i.type === "reasoning") {
      let b: Json; try { b = JSON.parse(i.encrypted_content); } catch { continue; } // notes of another provider
      const earlier = messages[messages.length - 1]?.role === "assistant" ? messages.slice(0, -1) : messages;
      if (writtenFor.get(seal(b)) === before(body, earlier)) add("assistant", b);
    } else if (i.role === "user" || i.role === "assistant") blocks(i.content).forEach((b) => add(i.role, b));
  }
  return { ...body, messages };
}

export function fromAnthropic(answer: Json, sent: Json): Json {
  const output = (answer.content ?? []).flatMap((b: Json, n: number): Json[] => {
    const id = `${answer.id}_${n}`;
    if (b.type === "text") return [{ id, type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: b.text, annotations: [] }] }];
    if (b.type === "tool_use") return [{ id, type: "function_call", call_id: b.id, name: b.name, arguments: JSON.stringify(b.input), status: "completed" }];
    if (b.type === "thinking" || b.type === "redacted_thinking") { writtenFor.set(seal(b), before(sent, sent.messages)); return [{ id, type: "reasoning", summary: [], encrypted_content: JSON.stringify(b) }]; }
    return [];
  });
  const u = answer.usage ?? {}, input_tokens = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), output_tokens = u.output_tokens ?? 0;
  return { id: answer.id, object: "response", status: "completed", model: answer.model, output, usage: { input_tokens, output_tokens, total_tokens: input_tokens + output_tokens } };
}
