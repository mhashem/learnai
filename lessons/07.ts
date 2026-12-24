import { callModel, world, type FunctionCall, type Item, type Tool } from "lab";

/** Describes a tool. `fields` maps each argument to its type. */
function tool(name: string, description: string, fields: Record<string, { type: string }> = {}): Tool {
  return {
    type: "function",
    name,
    description,
    parameters: { type: "object", properties: fields, required: Object.keys(fields), additionalProperties: false },
    strict: true,
  };
}

const tools = [
  tool("get_status", "Error rate, database pool usage and running release of the checkout service."),
  tool("get_release", "What changed in one release. Takes the full release id, for example checkout-41.", { id: { type: "string" } }),
  tool("get_logs", "Recent log lines of the checkout service, oldest first."),
];

async function runTool(name: string, args: any): Promise<unknown> {
  if (name === "get_status") return world.status();
  if (name === "get_release") return world.release(args.id);
  if (name === "get_logs") return world.logs();
  throw new Error(`Unknown tool "${name}". You have: ${tools.map((tool) => tool.name).join(", ")}.`);
}

const MAX_OUTPUT = 1500;

/** Keeps long output small, and tells the model that something is missing. */
function cap(text: string): string {
//[[
  if (text.length <= MAX_OUTPUT) return text;
  return `[cut: showing the last ${MAX_OUTPUT} of ${text.length} characters]\n${text.slice(-MAX_OUTPUT)}`;
//==
  // If the text is longer than MAX_OUTPUT:
  //   keep the END (text.slice(-MAX_OUTPUT)), because failures are at the bottom of a log,
  //   and put a line on top that says it was cut and how long it really was.
  return text;
//]]
}

async function execute(call: FunctionCall): Promise<string> {
  try {
    const result = await runTool(call.name, JSON.parse(call.arguments));
    return cap(typeof result === "string" ? result : JSON.stringify(result));
  } catch (error) {
    return `error: ${(error as Error).message}`;
  }
}

const instructions = "You help with production incidents. Look before you answer.";
const MAX_TURNS = 8;

export async function agent(task: string) {
  const transcript: Item[] = [{ role: "user", content: task }];

  for (let turn = 1; turn <= MAX_TURNS; turn++) {
    const response = await callModel({ instructions, input: transcript, tools });
    transcript.push(...response.output);

    const calls = response.output.filter((item) => item.type === "function_call");
    if (calls.length === 0) return response.output_text;

    for (const call of calls) {
      transcript.push({ type: "function_call_output", call_id: call.call_id, output: await execute(call) });
    }
  }

  return `Stopped after ${MAX_TURNS} turns.`;
}
