import { callModel, type Item, type Tool } from "lab";

const tools: Tool[] = [
//[[
  {
    type: "function",
    name: "get_status",
    description: "Error rate, database pool usage and running release of the checkout service.",
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
//==
  // 1. Describe one tool here. It needs:
  //    type: "function"
  //    name: "get_status"
  //    description: what it tells you, and about which service
  //    parameters: { type: "object", properties: {}, required: [], additionalProperties: false }
  //    strict: true
//]]
];

export async function agent(task: string) {
  const transcript: Item[] = [{ role: "user", content: task }];

  const response = await callModel({
    instructions: "You help with production incidents. Look before you answer.",
    input: transcript,
//[[
    tools,
//==
    // 2. Send the tools along with the request.
//]]
  });

  const call = response.output.find((item) => item.type === "function_call");
  return call ? `The model wants to run ${call.name}` : response.output_text;
}
