import { callModel } from "lab";

export async function agent(task: string) {
  const response = await callModel({
    instructions: "You help with production incidents. Be brief.",
//[[
    input: [{ role: "user", content: task }],
  });

  return response.output_text;
//==
    // 1. Send the task as one user message: { role: "user", content: task }
    input: [],
  });

  // 2. Return the model's text. It is in response.output_text
  return "";
//]]
}
