import { callModel, world, type Item, type Tool } from "lab";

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
  throw new Error(`Unknown tool "${name}".`);
}

const instructions = "You help with production incidents. Look before you answer.";
const MAX_TURNS = 8;

export async function agent(task: string) {
  const transcript: Item[] = [{ role: "user", content: task }];

//[[
  for (let turn = 1; turn <= MAX_TURNS; turn++) {
    const response = await callModel({ instructions, input: transcript, tools });
    transcript.push(...response.output);

    const calls = response.output.filter((item) => item.type === "function_call");
    if (calls.length === 0) return response.output_text;

    for (const call of calls) {
      const result = await runTool(call.name, JSON.parse(call.arguments));
      transcript.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(result) });
    }
  }

  return `Stopped after ${MAX_TURNS} turns.`;
//==
  // Repeat, at most MAX_TURNS times:
  //   1. Call the model and push response.output.
  //   2. Collect the function calls:
  //      response.output.filter((item) => item.type === "function_call")
  //   3. If there are none, return response.output_text.
  //   4. Otherwise run each one with runTool(call.name, JSON.parse(call.arguments))
  //      and push a function_call_output for it.

  return `Stopped after ${MAX_TURNS} turns.`;
//]]
}
