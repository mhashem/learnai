import { callModel, world, type FunctionCall, type Item, type Tool } from "lab";

const tools: Tool[] = [
  {
    type: "function",
    name: "get_status",
    description: "Error rate, database pool usage and running release of the checkout service.",
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    type: "function",
    name: "get_release",
    description: "What changed in one release. Takes the full release id, for example checkout-41.",
    parameters: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
    strict: true,
  },
];

async function runTool(name: string, args: any): Promise<unknown> {
  if (name === "get_status") return world.status();
  if (name === "get_release") return world.release(args.id);
//[[
  throw new Error(`Unknown tool "${name}". You have: ${tools.map((tool) => tool.name).join(", ")}.`);
//==
  // 2. Make this message useful: say which tools do exist.
  throw new Error("Unknown tool.");
//]]
}

/** Runs one call and always returns text, even when the tool fails. */
async function execute(call: FunctionCall): Promise<string> {
//[[
  try {
    return JSON.stringify(await runTool(call.name, JSON.parse(call.arguments)));
  } catch (error) {
    return `error: ${(error as Error).message}`;
  }
//==
  // 1. Catch anything that goes wrong and return it as text that starts with "error: ".
  return JSON.stringify(await runTool(call.name, JSON.parse(call.arguments)));
//]]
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
