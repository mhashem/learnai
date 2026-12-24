import type { Ev, Json, RunRecord, Scenario } from "./types";

type Sim = (s: Scenario) => Promise<RunRecord>;
export interface Check { label: string; test(sim: Sim): Promise<boolean | string> }
export interface Lesson {
  id: string; title: string; lead: string; body: string[]; goals: string[]; hints: string[];
  /** What the Run button sends. Several entries are several messages to the same agent. */
  run: Scenario;
  checks: Check[];
}

const ASK = "Checkout errors jumped to 18% after the last deploy. What happened?";
const FIX = "Checkout errors jumped to 18% after the last deploy. Find the cause and fix it.";

const reqs = (r: RunRecord) => r.events.filter((e): e is Extract<Ev, { k: "request" }> => e.k === "request").map((e) => e.body);
const last = <T,>(a: T[]) => a[a.length - 1];
const outputs = (b?: Json): Json[] => (b?.input ?? []).filter((i: Json) => i.type === "function_call_output");
const ran = (r: RunRecord, name: string) => r.events.some((e) => e.k === "world" && e.name === name && e.ok);
/** A crash explains more than a failed check, so show it first. */
const ok = (r: RunRecord, pass: boolean, why: string) => (pass ? true : r.error ? `Your code stopped with: ${r.error}` : why);

export const lessons: Lesson[] = [
  {
    id: "01", title: "Your first request",
    lead: "A model is a function: text goes in, text comes out. Everything else in this course is the program around that function.",
    body: [
      "<code>callModel</code> sends one HTTP request to the model you chose. The important field is <code>input</code>, a list of messages. The page adds the model name and your key, so your code never touches either.",
      "Run it and read the answer closely. The model sounds helpful, but it has seen nothing except your sentence. It is guessing.",
    ],
    goals: ["Send the task as a user message", "Return the model's text"],
    hints: ["<code>input</code> takes a list. Put one object in it, with a <code>role</code> and a <code>content</code>.", "The text is already collected for you in <code>response.output_text</code>."],
    run: { tasks: [ASK] },
    checks: [
      { label: "The request contains your task as a user message", test: async (sim) => { const r = await sim({ tasks: ["Is checkout up?"] }); return ok(r, reqs(r).some((b) => b.input?.some((i: Json) => i.role === "user" && JSON.stringify(i.content).includes("Is checkout up?"))), "No request carried the task. Put it in input as { role: \"user\", content: task }."); } },
      { label: "The agent returns what the model said", test: async (sim) => { const r = await sim({ tasks: [ASK] }); return ok(r, /guess/.test(r.answers[0] ?? ""), "The agent returned something else. Return response.output_text."); } },
    ],
  },
  {
    id: "02", title: "The model forgets",
    lead: "Every request starts from zero. What looks like memory is your program sending the conversation again.",
    body: [
      "The list you send is called the <b>transcript</b>. You own it. After each answer you add the user's message and the model's output, and you send all of it next time.",
      "Run the starting code first. The agent gets two messages, and it can't answer the second one, although you told it a moment ago.",
    ],
    goals: ["Keep every user message", "Keep every model output", "Send the whole transcript each time"],
    hints: ["<code>transcript.push({ role: \"user\", content: message })</code> before the call.", "<code>response.output</code> is a list, so spread it: <code>transcript.push(...response.output)</code>."],
    run: { tasks: ["My service is called checkout.", "What is my service called?"] },
    checks: [
      { label: "The second request contains the first message", test: async (sim) => { const r = await sim({ tasks: ["My service is called billing.", "What is my service called?"] }); return ok(r, JSON.stringify(last(reqs(r))?.input ?? "").includes("called billing"), "The last request only had the newest message. Send the transcript."); } },
      { label: "It also contains the model's own answer", test: async (sim) => { const r = await sim({ tasks: ["My service is called billing.", "What is my service called?"] }); return ok(r, !!last(reqs(r))?.input?.some((i: Json) => i.role === "assistant"), "The model's first answer is missing. Push response.output after each call."); } },
      { label: "The agent remembers the name", test: async (sim) => { const r = await sim({ tasks: ["My service is called billing.", "What is my service called?"] }); return ok(r, /billing/.test(r.answers[1] ?? ""), "It still doesn't know the name."); } },
    ],
  },
  {
    id: "03", title: "Offer it a tool",
    lead: "A model can't run anything. It can only ask. A tool is your offer: here is something I could do for you.",
    body: [
      "You describe a function with a name, a description and its parameters. The parameters are written as JSON Schema, a standard way to describe the shape of data. The model reads all of it and decides whether to ask.",
      "When it does, the answer holds a <code>function_call</code> and no text. Nothing has happened yet. Watch the production box on the stage: it doesn't move.",
    ],
    goals: ["Describe the get_status tool", "Send it with the request"],
    hints: ["The comment lists the five fields. Write the description for a colleague who can't see your code.", "Add <code>tools,</code> to the request, next to <code>input</code>."],
    run: { tasks: [ASK] },
    checks: [
      { label: "The request offers a tool called get_status", test: async (sim) => { const r = await sim({ tasks: [ASK] }); return ok(r, !!reqs(r)[0]?.tools?.some((t: Json) => t.name === "get_status"), "The request has no get_status tool. Fill the tools list and send it."); } },
      { label: "Its description says what it tells you", test: async (sim) => { const r = await sim({ tasks: [ASK] }); const d = reqs(r)[0]?.tools?.[0]?.description ?? ""; return ok(r, d.trim().split(/\s+/).length >= 5, "The description is missing or too short to choose by."); } },
      { label: "The model asks for it, and nothing runs", test: async (sim) => { const r = await sim({ tasks: [ASK] }); return ok(r, /get_status/.test(r.answers[0] ?? "") && !ran(r, "status"), "Expected the agent to report that the model wants get_status."); } },
    ],
  },
  {
    id: "04", title: "Run it and report back",
    lead: "The model asked. Now your program acts, and tells it what happened.",
    body: [
      "You add two things to the transcript: the request the model made, and your result. The <code>call_id</code> ties them together, so the model knows which question you are answering.",
      "Then you call it again. This time the answer rests on something real.",
    ],
    goals: ["Add the model's call to the transcript", "Run world.status()", "Send the result back with the same call_id"],
    hints: ["Order matters: first <code>transcript.push(...first.output)</code>, then the result.", "<code>output</code> has to be text, so wrap the result in <code>JSON.stringify</code>.", "The second call looks exactly like the first. Only the transcript has grown."],
    run: { tasks: [ASK] },
    checks: [
      { label: "The status is really read", test: async (sim) => { const r = await sim({ tasks: [ASK] }); return ok(r, ran(r, "status"), "world.status() was never called."); } },
      { label: "The result goes back with the right call_id", test: async (sim) => { const r = await sim({ tasks: [ASK] }); return ok(r, outputs(last(reqs(r))).length === 1, "The last request has no function_call_output."); } },
      { label: "The answer uses what the tool found", test: async (sim) => { const r = await sim({ tasks: [ASK] }); return ok(r, /18\.2/.test(r.answers[0] ?? ""), "The answer doesn't mention the measured error rate."); } },
    ],
  },
  {
    id: "05", title: "The loop",
    lead: "One question leads to the next. Put the call and the tools in a loop, and you have an agent.",
    body: [
      "Call the model. If it asks for tools, run them, add the results and go round again. If it asks for nothing, it is finished.",
      "The limit is not optional. A confused model can ask for the same thing forever, and with a real provider each round costs money. One of the checks uses a model that never stops.",
    ],
    goals: ["Repeat until the model asks for nothing", "Run every call in a response", "Stop at MAX_TURNS"],
    hints: ["Use a <code>for</code> loop that counts turns, so the limit is built in.", "Inside it, do what you did in step 4, but for every call: <code>for (const call of calls)</code>.", "The <code>return response.output_text</code> goes inside the loop. The \"Stopped\" line stays after it."],
    run: { tasks: [ASK] },
    checks: [
      { label: "It follows the trail from the status to the release", test: async (sim) => { const r = await sim({ tasks: [ASK] }); return ok(r, ran(r, "status") && ran(r, "release"), "It should read the status, then look up the release."); } },
      { label: "It finds the cause", test: async (sim) => { const r = await sim({ tasks: [ASK] }); return ok(r, /80 to 20/.test(r.answers[0] ?? ""), "The answer doesn't name the change from 80 to 20."); } },
      { label: "It stops when the model never does", test: async (sim) => { const r = await sim({ tasks: [ASK], quirks: { endless: true } }); const n = reqs(r).length; return ok(r, !r.error && n > 1 && n <= 12, n <= 1 ? "There is no loop yet." : "The loop kept going. Stop after MAX_TURNS."); } },
    ],
  },
  {
    id: "06", title: "Errors are instructions",
    lead: "Models pass wrong arguments and call tools that don't exist. That is normal. A crash is not.",
    body: [
      "Run the starting code. The model asks for a release called \"checkout\", which doesn't exist, and your whole program dies.",
      "Send the error back as an ordinary result instead. The model reads it and tries again. So write the message for someone who has to act on it: <i>not found</i> is a dead end, <i>release ids look like checkout-41</i> is a direction.",
    ],
    goals: ["Turn every failure into text for the model", "Say which tools do exist"],
    hints: ["Put the body of <code>execute</code> in <code>try { ... } catch (error) { ... }</code>.", "<code>JSON.parse</code> can fail too, so keep it inside the <code>try</code>."],
    run: { tasks: [ASK], quirks: { wrongId: true } },
    checks: [
      { label: "A wrong release id doesn't stop the agent", test: async (sim) => { const r = await sim({ tasks: [ASK], quirks: { wrongId: true } }); return ok(r, /80 to 20/.test(r.answers[0] ?? ""), "The model didn't recover from the wrong id."); } },
      { label: "The model gets to read the error", test: async (sim) => { const r = await sim({ tasks: [ASK], quirks: { wrongId: true } }); return ok(r, outputs(last(reqs(r))).some((o) => /^error/i.test(o.output) && /look like/.test(o.output)), "The original error message should reach the model, starting with \"error: \"."); } },
      { label: "An unknown tool gets a list of the real ones", test: async (sim) => { const r = await sim({ tasks: [ASK], quirks: { ghostTool: true } }); return ok(r, outputs(last(reqs(r))).some((o) => /^error/i.test(o.output) && /get_status/.test(o.output) && /get_release/.test(o.output)), "When the tool is unknown, name the tools that exist."); } },
    ],
  },
  {
    id: "07", title: "Put a lid on it",
    lead: "Tool results stay in the transcript, and the transcript is sent again on every turn. One big log costs you every time.",
    body: [
      "There is a new tool here, <code>get_logs</code>, and it returns 700 lines. Run the starting code and look at the token count in the Calls tab.",
      "Cut long output before it goes in. Keep the end, because that is where a log says what broke. And always say that you cut it. A model that isn't told will reason as if it saw everything.",
    ],
    goals: ["Limit every result to MAX_OUTPUT", "Keep the end", "Tell the model that something is missing"],
    hints: ["Return early when the text is short enough.", "<code>text.slice(-MAX_OUTPUT)</code> gives you the last characters."],
    run: { tasks: [ASK] },
    checks: [
      { label: "No result is much longer than the limit", test: async (sim) => { const r = await sim({ tasks: [ASK] }); const m = Math.max(0, ...outputs(last(reqs(r))).map((o) => o.output.length)); return ok(r, m > 0 && m < 1800, `The longest result has ${m.toLocaleString("en")} characters.`); } },
      { label: "The end of the log survives", test: async (sim) => { const r = await sim({ tasks: [ASK] }); return ok(r, outputs(last(reqs(r))).some((o) => o.output.length < 1800 && /FATAL/.test(o.output)), "The FATAL line at the end of the log is gone, or the log wasn't cut."); } },
      { label: "The model is told about the cut", test: async (sim) => { const r = await sim({ tasks: [ASK] }); return ok(r, outputs(last(reqs(r))).some((o) => /cut|truncat|omitted|missing|showing/i.test(o.output)), "Add a line that says the output was cut."); } },
    ],
  },
  {
    id: "08", title: "The gate",
    lead: "So far your agent only reads. Now it gets a tool that changes production.",
    body: [
      "Run the starting code and watch the stage. The agent rolls production back, and nobody was asked. You could write <i>ask first</i> in the instructions, and the model would usually listen. Usually.",
      "Put the rule in code. The model proposes, the harness decides. When the answer is no, say why and what to do instead, so that the model doesn't go looking for a way around.",
    ],
    goals: ["Ask a person before rollback runs", "Don't ask about harmless tools", "Explain a refusal to the model"],
    hints: ["<code>NEEDS_APPROVAL.has(call.name)</code> tells you whether to ask.", "The check goes before the <code>try</code>, so that a refused tool never starts."],
    run: { tasks: [FIX] },
    checks: [
      { label: "When you decline, production doesn't change", test: async (sim) => { const r = await sim({ tasks: [FIX], approve: false }); return ok(r, r.world.release === "checkout-42" && r.events.some((e) => e.k === "ask"), "Production was rolled back without a yes."); } },
      { label: "The model hears why, and recommends instead", test: async (sim) => { const r = await sim({ tasks: [FIX], approve: false }); return ok(r, outputs(last(reqs(r))).some((o) => /^blocked/i.test(o.output)) && /recommend/i.test(r.answers[0] ?? ""), "Send back text that starts with \"blocked: \" when the answer is no."); } },
      { label: "When you approve, the rollback runs", test: async (sim) => { const r = await sim({ tasks: [FIX], approve: true }); return ok(r, r.world.release === "checkout-41" && r.events.some((e) => e.k === "ask"), "It should ask, then roll back."); } },
      { label: "Only the rollback asks", test: async (sim) => { const r = await sim({ tasks: [FIX], approve: true }); const n = r.events.filter((e) => e.k === "ask").length; return ok(r, n === 1, `It asked ${n} times. One is right.`); } },
    ],
  },
  {
    id: "09", title: "Check the answer",
    lead: "The final answer is a proposal too. Something outside the model has to check it.",
    body: [
      "Here the agent must end with a line that names its evidence. The model will cite a tool that never ran, and the answer will look perfectly fine.",
      "Your program knows better, because it ran the tools. Compare the claim with your own record. If they don't match, send the answer back with the reason, a limited number of times.",
    ],
    goals: ["Record which tools really ran", "Find invented evidence", "Send a bad answer back, at most twice"],
    hints: ["Add to <code>observed</code> after <code>runTool</code> succeeds, not before.", "<code>cited.filter((name) => !observed.has(name))</code> gives you the invented names.", "Test the limit before you add to <code>repairs</code>."],
    run: { tasks: [ASK], quirks: { invent: "once" } },
    checks: [
      { label: "Invented evidence is sent back", test: async (sim) => { const r = await sim({ tasks: [ASK], quirks: { invent: "once" } }); return ok(r, !!last(reqs(r))?.input?.some((i: Json) => i.role === "user" && /^reject/i.test(String(i.content)) && /search_traces/.test(String(i.content))), "The rejection should start with \"Rejected.\" and name search_traces."); } },
      { label: "The final answer cites only tools that ran", test: async (sim) => { const r = await sim({ tasks: [ASK], quirks: { invent: "once" } }); return ok(r, /EVIDENCE: get_status, get_release/.test(r.answers[0] ?? ""), "The answer that came out still has invented evidence."); } },
      { label: "It gives up on a model that keeps inventing", test: async (sim) => { const r = await sim({ tasks: [ASK], quirks: { invent: "always" } }); const n = r.events.filter((e) => e.k === "request" && /^reject/i.test(String(last(e.body.input as Json[])?.content))).length; return ok(r, n === 2 && !/EVIDENCE/.test(r.answers[0] ?? ""), n > 2 ? "It keeps repairing. Stop after MAX_REPAIRS." : "After two repairs, return a message that says the answer isn't verified."); } },
      { label: "An honest answer passes the first time", test: async (sim) => { const r = await sim({ tasks: [ASK] }); return ok(r, /EVIDENCE: get_status, get_release/.test(r.answers[0] ?? "") && !JSON.stringify(last(reqs(r))?.input ?? "").includes("Reject"), "A correct answer was rejected."); } },
    ],
  },
  {
    id: "10", title: "Make room",
    lead: "The transcript only grows, and the space a model can read is limited. Sooner or later you have to let go of the details.",
    body: [
      "When the transcript gets too long, ask the model for a summary and carry on with that. This is called <b>compaction</b>.",
      "Timing matters. If you cut between a function call and its result, the provider refuses the request. The safe moment is just before a new message, when nothing is half done. And because every summary loses something, rules that matter belong in the instructions, which are sent every time.",
    ],
    goals: ["Ask for a summary when the transcript is too long", "Replace the transcript with it", "Do it before the new message goes in"],
    hints: ["Send <code>[...transcript, { role: \"user\", content: \"Summarize ...\" }]</code> without any tools.", "Then set <code>transcript = [{ role: \"user\", content: `Summary ...` }]</code>. One message is enough.", "<code>await compact()</code> is the first line of <code>agent</code>."],
    run: { tasks: [ASK, "Which setting did the release change?"] },
    checks: [
      { label: "The agent asks for a summary", test: async (sim) => { const r = await sim({ tasks: [ASK, "Which setting did the release change?"] }); return ok(r, reqs(r).some((b) => /summar/i.test(JSON.stringify(last(b.input as Json[])?.content ?? ""))), "No request asked for a summary."); } },
      { label: "The next request is small", test: async (sim) => { const r = await sim({ tasks: [ASK, "Which setting did the release change?"] }); const n = JSON.stringify(last(reqs(r))?.input ?? "").length; return ok(r, n < 1500, `The last request still carries ${n.toLocaleString("en")} characters.`); } },
      { label: "It still knows the answer", test: async (sim) => { const r = await sim({ tasks: [ASK, "Which setting did the release change?"] }); return ok(r, /DB_POOL_SIZE/.test(r.answers[1] ?? ""), "The fact got lost on the way."); } },
      { label: "A short talk isn't summarized", test: async (sim) => { const r = await sim({ tasks: ["My service is called billing.", "What is my service called?"] }); return ok(r, reqs(r).length === 2 && /billing/.test(r.answers[1] ?? ""), "It compacted although the transcript was short."); } },
    ],
  },
  {
    id: "11", title: "Your own harness",
    lead: "This is everything you built, in one file. Now it's yours.",
    body: [
      "The top part is your agent: its instructions and its toolbox. The bottom part is the harness, and it works for any toolbox.",
      "Add a tool of your own. It can be anything your code can answer, such as <code>who_is_on_call</code>. If you connected a real model, change the task below and see how it copes. When you like it, copy the code. Outside this page you need to write only one function yourself: <code>callModel</code>, a <code>fetch</code> to your provider.",
    ],
    goals: ["Add a tool to the toolbox", "Keep the gate and the evidence check working"],
    hints: ["Copy the <code>get_status</code> entry, rename it, and return any value from <code>run</code>: <code>run: async () => \"Rana, until 18:00\"</code>."],
    run: { tasks: [FIX], quirks: { wrongId: true, invent: "once" } },
    checks: [
      { label: "The toolbox has a tool of yours", test: async (sim) => { const r = await sim({ tasks: [FIX], approve: true }); return ok(r, (reqs(r)[0]?.tools ?? []).length > 4, "Add a fifth tool."); } },
      { label: "Your tool runs without an error", test: async (sim) => { const r = await sim({ tasks: [FIX], approve: true }); const known = /^(get_status|get_release|get_logs|rollback)$/; const items: Json[] = last(reqs(r))?.input ?? []; const c = items.find((i) => i.type === "function_call" && !known.test(i.name)); const o = c && outputs(last(reqs(r))).find((x) => x.call_id === c.call_id); return ok(r, !!o && !/^(error|blocked)/i.test(o.output), o ? `It returned: ${o.output.slice(0, 120)}` : "The model never got to use it."); } },
      { label: "The gate still holds", test: async (sim) => { const r = await sim({ tasks: [FIX], approve: false }); return ok(r, r.world.release === "checkout-42", "Production changed without a yes."); } },
      { label: "Invented evidence is still caught", test: async (sim) => { const r = await sim({ tasks: [FIX], approve: true, quirks: { invent: "once" } }); return ok(r, !/search_traces/.test(r.answers[0] ?? "search_traces"), "The final answer cites a tool that never ran."); } },
    ],
  },
];
