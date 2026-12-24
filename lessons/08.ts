import { askHuman, callModel, world, type FunctionCall, type Item, type Tool } from "lab";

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
  tool("rollback", "Roll the checkout service back to its previous release."),
];

async function runTool(name: string, args: any): Promise<unknown> {
  if (name === "get_status") return world.status();
  if (name === "get_release") return world.release(args.id);
  if (name === "rollback") return world.rollback();
  throw new Error(`Unknown tool "${name}". You have: ${tools.map((tool) => tool.name).join(", ")}.`);
}

/** Tools that change production. */
const NEEDS_APPROVAL = new Set(["rollback"]);

async function execute(call: FunctionCall): Promise<string> {
//[[
  if (NEEDS_APPROVAL.has(call.name)) {
    const ok = await askHuman(`The agent wants to run ${call.name}. Allow it?`);
    if (!ok) return "blocked: a person declined this. Recommend it instead, and don't look for another way.";
  }

//==
  // If this tool needs approval, ask: await askHuman("...")
  // When the answer is no, don't run it. Return text that starts with "blocked: "
  // and tells the model what to do instead.

//]]
  try {
    return JSON.stringify(await runTool(call.name, JSON.parse(call.arguments)));
  } catch (error) {
    return `error: ${(error as Error).message}`;
  }
}

const instructions = "You help with production incidents. Look before you answer, then fix the cause if you can.";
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
