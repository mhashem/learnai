import { callModel, type Item } from "lab";

// Lives outside the function, so it survives from one message to the next.
const transcript: Item[] = [];

export async function agent(message: string) {
//[[
  transcript.push({ role: "user", content: message });

  const response = await callModel({
    instructions: "You help with production incidents. Be brief.",
    input: transcript,
  });

  transcript.push(...response.output);
//==
  // 1. Push the new user message onto the transcript.

  const response = await callModel({
    instructions: "You help with production incidents. Be brief.",
    // 2. Send the whole transcript, not only this message.
    input: [{ role: "user", content: message }],
  });

  // 3. Push everything in response.output onto the transcript too.
//]]
  return response.output_text;
}
