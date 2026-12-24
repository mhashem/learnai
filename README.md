# Harness Lab

[![CI](https://github.com/mhashem/learnai/actions/workflows/ci.yml/badge.svg)](https://github.com/mhashem/learnai/actions/workflows/ci.yml)

An interactive course by RxStack: build an AI agent's harness in the browser, step by step, in TypeScript.

## Run it

You need Node.js 22 or newer.

    npm install
    npm run build
    npm start

Open http://localhost:4173. To use another port: `PORT=5000 npm start`.

## Use a real model

On the first page choose **OpenAI** or **Anthropic**, paste your API key, press **Check key** and choose a model.

- Get a key at https://platform.openai.com/api-keys or https://platform.claude.com/settings/keys. A ChatGPT or Claude subscription is not an API key.
- The page sends its requests to `server.mjs` on your own computer, which passes them on to the provider you chose.
- The server listens only on your computer. It doesn't store or log keys.
- A key stays in the browser tab and is gone when you close it. Your agent's code runs in a separate worker and can't see it.
- The provider bills each **Run** to your account. A run stops after 30 model calls. **Check** always uses the free practice model.
- The lessons use the shape of OpenAI's Responses API. For Claude, `src/anthropic.ts` translates each call to the Messages API. The **Calls** tab shows both.

Progress and code are saved in the browser (localStorage), per address and browser.

## Change it

    npm test        # every solution passes its checks, every starting file fails them
    npm run build   # writes dist/

| Where | What |
|---|---|
| `lessons/01.ts` to `11.ts` | The code of each step. `//[[` solution `//==` starting code `//]]` |
| `src/lessons.ts` | Text, hints and checks |
| `scripts/captions.mjs` | Captions of the animations. The animations are recorded from real runs at build time |
| `src/practice.ts` | The scripted practice model |
| `src/provider.ts` | Providers. Add one here, and its addresses in `server.mjs` |
| `src/anthropic.ts` | Translation to and from Anthropic's format |
| `src/runtime.ts` | What `import ... from "lab"` gives the learner |
| `src/stage.ts`, `src/brain.ts` | The animated picture |

GitHub Actions runs the tests, the build and the type check on every push to `main` and on every pull request. Each run also offers the built site as a download.
