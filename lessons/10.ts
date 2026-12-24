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
  if (name === "get_logs") return (await world.logs()).slice(-3000);
  throw new Error(`Unknown tool "${name}". You have: ${tools.map((tool) => tool.name).join(", ")}.`);
}

async function execute(call: FunctionCall): Promise<string> {
  try {
    return JSON.stringify(await runTool(call.name, JSON.parse(call.arguments)));
  } catch (error) {
    return `error: ${(error as Error).message}`;
  }
}

let transcript: Item[] = [];
const MAX_TRANSCRIPT = 2500; // characters. Real harnesses count tokens and allow far more.

/** When the transcript is too long, replaces it with a summary. */
async function compact() {
  if (JSON.stringify(transcript).length <= MAX_TRANSCRIPT) return;
//[[
  const response = await callModel({
    input: [
      ...transcript,
      { role: "user", content: "Summarize this work for a colleague who takes over: goal, facts with exact names and numbers, open questions." },
    ],
  });
  transcript = [{ role: "user", content: `Summary of the work so far: ${response.output_text}` }];
//==
  // 1. Call the model with the transcript plus one user message that asks it to
  //    "Summarize this work": the goal, the facts with exact names and numbers, what is open.
  // 2. Replace the transcript with ONE user message that holds the summary.
//]]
}

const instructions = "You help with production incidents. Look before you answer.";
const MAX_TURNS = 8;

export async function agent(message: string) {
//[[
  await compact();
//==
  // 3. Compact here, before the new message goes in. At this point every
  //    function call already has its output, so nothing is cut in half.
//]]
  transcript.push({ role: "user", content: message });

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
