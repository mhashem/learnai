import { askHuman, callModel, world, type FunctionCall, type Item, type Tool } from "lab";

// ---------------------------------------------------------------- your agent

const instructions =
  "You help with production incidents. Look before you answer, then fix the cause if you can. " +
  "End your answer with one line: EVIDENCE: followed by the names of the tools you used, separated by commas.";

interface MyTool { about: string; fields?: Record<string, { type: string }>; asks?: boolean; run(args: any): Promise<unknown> }

// Add a tool here. Set `asks: true` when a person must approve it.
const toolbox: Record<string, MyTool> = {
  get_status: {
    about: "Error rate, database pool usage and running release of the checkout service.",
    run: () => world.status(),
  },
  get_release: {
    about: "What changed in one release. Takes the full release id, for example checkout-41.",
    fields: { id: { type: "string" } },
    run: ({ id }) => world.release(id),
  },
  get_logs: {
    about: "Recent log lines of the checkout service, oldest first.",
    run: () => world.logs(),
  },
//[[
  who_is_on_call: {
    about: "Name of the engineer who is on call right now.",
    run: async () => "Rana, until 18:00",
  },
//]]
  rollback: {
    about: "Roll the checkout service back to its previous release.",
    asks: true,
    run: () => world.rollback(),
  },
};

// --------------------------------------------------------------- the harness

const LIMIT = { turns: 12, repairs: 2, output: 1500 };

const tools: Tool[] = Object.entries(toolbox).map(([name, { about, fields = {} }]) => ({
  type: "function",
  name,
  description: about,
  parameters: { type: "object", properties: fields, required: Object.keys(fields), additionalProperties: false },
  strict: true,
}));

let observed = new Set<string>();

function cap(text: string) {
  return text.length <= LIMIT.output ? text : `[cut: showing the last ${LIMIT.output} of ${text.length} characters]\n${text.slice(-LIMIT.output)}`;
}

async function execute(call: FunctionCall): Promise<string> {
  const tool = toolbox[call.name];
  if (!tool) return `error: Unknown tool "${call.name}". You have: ${Object.keys(toolbox).join(", ")}.`;
  if (tool.asks && !(await askHuman(`The agent wants to run ${call.name}. Allow it?`))) {
    return "blocked: a person declined this. Recommend it instead, and don't look for another way.";
  }
  try {
    const result = await tool.run(JSON.parse(call.arguments));
    observed.add(call.name);
    return cap(typeof result === "string" ? result : JSON.stringify(result));
  } catch (error) {
    return `error: ${(error as Error).message}`;
  }
}

function findProblem(answer: string): string | null {
  const line = /EVIDENCE:\s*(.+)/.exec(answer);
  if (!line) return "The EVIDENCE line is missing.";
  const cited = line[1].split(",").map((name) => name.trim().replace(/[.`]/g, ""));
  const invented = cited.filter((name) => !observed.has(name));
  return invented.length > 0 ? `You never ran: ${invented.join(", ")}.` : null;
}

export async function agent(task: string) {
  const transcript: Item[] = [{ role: "user", content: task }];
  observed = new Set();
  let repairs = 0;

  for (let turn = 1; turn <= LIMIT.turns; turn++) {
    const response = await callModel({ instructions, input: transcript, tools });
    transcript.push(...response.output);

    const calls = response.output.filter((item) => item.type === "function_call");
    for (const call of calls) {
      transcript.push({ type: "function_call_output", call_id: call.call_id, output: await execute(call) });
    }
    if (calls.length > 0) continue;

    const problem = findProblem(response.output_text);
    if (!problem) return response.output_text;
    if (repairs++ === LIMIT.repairs) return `Not verified. ${problem}`;
    transcript.push({ role: "user", content: `Rejected. ${problem} Cite only: ${[...observed].join(", ")}.` });
  }

  return `Stopped after ${LIMIT.turns} turns.`;
}
