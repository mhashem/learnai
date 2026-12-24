import { callModel, world, type Item, type Tool } from "lab";

const tools: Tool[] = [
  {
    type: "function",
    name: "get_status",
    description: "Error rate, database pool usage and running release of the checkout service.",
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
];

const instructions = "You help with production incidents. Look before you answer.";

export async function agent(task: string) {
  const transcript: Item[] = [{ role: "user", content: task }];

  const first = await callModel({ instructions, input: transcript, tools });
  const call = first.output.find((item) => item.type === "function_call");
  if (!call) return first.output_text;

//[[
  transcript.push(...first.output);

  const result = await world.status();
  transcript.push({
    type: "function_call_output",
    call_id: call.call_id,
    output: JSON.stringify(result),
  });

  const second = await callModel({ instructions, input: transcript, tools });
  return second.output_text;
//==
  // 1. Push first.output onto the transcript, so the model sees what it asked for.

  // 2. Run the real function: await world.status()

  // 3. Push the result:
  //    { type: "function_call_output", call_id: call.call_id, output: JSON.stringify(result) }

  // 4. Call the model again and return its text.
  return "";
//]]
}
