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
];

async function runTool(name: string, args: any): Promise<unknown> {
  if (name === "get_status") return world.status();
  if (name === "get_release") return world.release(args.id);
  throw new Error(`Unknown tool "${name}". You have: ${tools.map((tool) => tool.name).join(", ")}.`);
}

/** Names of the tools that really ran. Only execute() writes here. */
let observed = new Set<string>();

async function execute(call: FunctionCall): Promise<string> {
  try {
    const result = JSON.stringify(await runTool(call.name, JSON.parse(call.arguments)));
//[[
    observed.add(call.name);
//==
    // 1. Record that this tool ran: observed.add(call.name)
//]]
    return result;
  } catch (error) {
    return `error: ${(error as Error).message}`;
  }
}

/** Returns what is wrong with an answer, or null when it is fine. */
function findProblem(answer: string): string | null {
  const line = /EVIDENCE:\s*(.+)/.exec(answer);
  if (!line) return "The EVIDENCE line is missing.";
//[[
  const cited = line[1].split(",").map((name) => name.trim().replace(/[.`]/g, ""));
  const invented = cited.filter((name) => !observed.has(name));
  return invented.length > 0 ? `You never ran: ${invented.join(", ")}.` : null;
//==
  const cited = line[1].split(",").map((name) => name.trim().replace(/[.`]/g, ""));
  // 2. Find the names in `cited` that are not in `observed`.
  //    If there are any, return a sentence that lists them.
  return null;
//]]
}

const instructions =
  "You help with production incidents. Look before you answer. " +
  "End your answer with one line: EVIDENCE: followed by the names of the tools you used, separated by commas.";
const MAX_TURNS = 10;
const MAX_REPAIRS = 2;

export async function agent(task: string) {
  const transcript: Item[] = [{ role: "user", content: task }];
  observed = new Set();
  let repairs = 0;

  for (let turn = 1; turn <= MAX_TURNS; turn++) {
    const response = await callModel({ instructions, input: transcript, tools });
    transcript.push(...response.output);

    const calls = response.output.filter((item) => item.type === "function_call");
    for (const call of calls) {
      transcript.push({ type: "function_call_output", call_id: call.call_id, output: await execute(call) });
    }
    if (calls.length > 0) continue;

//[[
    const problem = findProblem(response.output_text);
    if (!problem) return response.output_text;
    if (repairs === MAX_REPAIRS) return `Not verified after ${MAX_REPAIRS} repairs. ${problem}`;

    repairs++;
    transcript.push({ role: "user", content: `Rejected. ${problem} Cite only: ${[...observed].join(", ")}.` });
//==
    // 3. Check the answer with findProblem(response.output_text).
    //    No problem: return the answer.
    //    Problem, and repairs is already MAX_REPAIRS: return `Not verified. ${problem}`
    //    Otherwise: add 1 to repairs and push a user message that starts with "Rejected."
    return response.output_text;
//]]
  }

  return `Stopped after ${MAX_TURNS} turns.`;
}
