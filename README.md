# .doT

[![CI](https://github.com/TanishSen/.doT/actions/workflows/ci.yml/badge.svg)](https://github.com/TanishSen/.doT/actions/workflows/ci.yml)

A small AI chatbot built on Google's Gemini API, in plain JavaScript with no dependencies.

**[Open .doT](https://dot-ten.vercel.app)**

![The .doT start page with four suggested questions](docs/screenshot.webp)

## What it does

- Answers appear while they are being written, and you can stop one halfway.
- It remembers the conversation, so you can ask follow-up questions. The chat lives in your browser tab and is gone when you close it.
- Shows bold text, lists and code blocks, and copies an answer with one click.
- Light and dark themes, works on phones and with the keyboard.

## How it works

```text
browser  ──messages──▶  api/chat.js  ──▶  Gemini
         ◀──text stream──  (holds the key)  ◀── events
```

| File | Purpose |
| --- | --- |
| `api/chat.js` | The only server code, a Vercel function. Checks the messages, calls Gemini and streams back the text |
| `public/script.js` | The conversation: sending, streaming, stopping, saving |
| `public/markdown.js` | Turns an answer into page elements without using HTML from the model |
| `dev-server.js` | Runs the same thing locally without Vercel |

The API key never reaches the browser. The function only accepts requests from its own page, limits how long messages and conversations can be, and doesn't pass on error details. There is no limit per visitor, so set a quota on the key, or a rate limit in Vercel's firewall, before sharing it widely.

## Run it

You need Node.js 22 or newer and a [Gemini API key](https://aistudio.google.com/apikey).

```bash
git clone https://github.com/TanishSen/.doT.git
cd .doT
cp .env.example .env   # then put your key in .env
npm run dev
```

Open <http://localhost:3000>. `npm test` runs the tests, which don't need a key.

## Deploy

Import the repository in Vercel and add `GEMINI_API_KEY` under Settings → Environment Variables. `GEMINI_MODEL` is optional and picks another [Gemini model](https://ai.google.dev/gemini-api/docs/models).
