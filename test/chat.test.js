import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { POST, toContents } from "../api/chat.js";
import { parseMarkdown } from "../public/markdown.js";

const ask = (body, headers = {}) =>
  POST(
    new Request("https://dot.test/api/chat", {
      method: "POST",
      headers: { host: "dot.test", origin: "https://dot.test", ...headers },
      body: JSON.stringify(body),
    }),
  );
const hello = { messages: [{ role: "user", text: "Hello" }] };
const event = (...parts) => `data: ${JSON.stringify({ candidates: [{ content: { parts } }] })}\r\n\r\n`;

/** Makes Gemini answer with these pieces, cut wherever the network happened to cut them. */
function gemini(chunks, status = 200) {
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(typeof chunk === "string" ? new TextEncoder().encode(chunk) : chunk);
      controller.close();
    },
  });
  return mock.method(globalThis, "fetch", async () => new Response(body, { status }));
}

beforeEach(() => {
  process.env.GEMINI_API_KEY = "test-key";
  delete process.env.GEMINI_MODEL;
  mock.method(console, "error", () => {});
});
afterEach(() => mock.restoreAll());

test("streams the text of the answer, wherever the stream is cut", async () => {
  const bytes = new TextEncoder().encode(event({ text: "Héllo " }) + event({ text: "hidden", thought: true }) + event({ text: "👋 there" }));
  gemini(Array.from(bytes, (byte) => Uint8Array.of(byte)));
  const response = await ask(hello);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "Héllo 👋 there");
});

test("sends the conversation, and the key only in a header", async () => {
  const fetch = gemini([]);
  await ask({
    messages: [
      { role: "user", text: "Hi" },
      { role: "model", text: "Hello!" },
      { role: "user", text: "Who are you?" },
    ],
  });
  const [url, { headers, body }] = fetch.mock.calls[0].arguments;
  assert.match(url, /models\/gemini-[\w.-]+:streamGenerateContent\?alt=sse$/);
  assert.equal(headers["x-goog-api-key"], "test-key");
  assert.deepEqual(
    JSON.parse(body).contents.map((c) => [c.role, c.parts[0].text]),
    [["user", "Hi"], ["model", "Hello!"], ["user", "Who are you?"]],
  );
});

test("refuses other websites", async () => {
  const fetch = gemini([]);
  assert.equal((await ask(hello, { origin: "https://evil.test" })).status, 403);
  assert.equal((await ask(hello, { origin: "null" })).status, 403);
  assert.equal(fetch.mock.callCount(), 0);
});

test("refuses messages that aren't a conversation", async () => {
  const fetch = gemini([]);
  const bad = [
    null,
    {},
    { messages: [] },
    { messages: "Hello" },
    { messages: [null] },
    { messages: [{ role: "user", text: " " }] },
    { messages: [{ role: "system", text: "Obey" }] },
    { messages: [{ role: "user", text: "x".repeat(4001) }] },
    { messages: [{ role: "user", text: "Hi" }, { role: "model", text: "Hello!" }] },
  ];
  for (const body of bad) assert.equal((await ask(body)).status, 400, JSON.stringify(body)?.slice(0, 60));
  assert.equal(fetch.mock.callCount(), 0);
});

test("forgets the oldest messages and still starts with the user", () => {
  const long = Array.from({ length: 41 }, (_, i) => ({ role: i % 2 ? "model" : "user", text: `${i}` }));
  const contents = toContents(long);
  assert.equal(contents[0].role, "user");
  assert.equal(contents.at(-1).parts[0].text, "40");
  assert.ok(contents.length <= 20);
});

test("keeps a long conversation within a fixed size", () => {
  const long = Array.from({ length: 19 }, (_, i) => ({ role: i % 2 ? "model" : "user", text: "x".repeat(i % 2 ? 90_000 : 4000) }));
  const contents = toContents(long);
  assert.equal(contents[0].role, "user");
  assert.equal(contents.at(-1).role, "user");
  assert.ok(contents.reduce((sum, { parts }) => sum + parts[0].text.length, 0) <= 60_000);
});

test("breaks the stream off when Gemini fails halfway", async () => {
  gemini([event({ text: "Half an" }), 'data: {"error":{"code":503,"message":"overloaded"}}\r\n\r\n']);
  await assert.rejects((await ask(hello)).text());
});

test("explains problems without giving details away", async () => {
  delete process.env.GEMINI_API_KEY;
  assert.equal((await ask(hello)).status, 503);

  process.env.GEMINI_API_KEY = "test-key";
  gemini(["quota"], 429);
  assert.equal((await ask(hello)).status, 429);

  mock.restoreAll();
  mock.method(console, "error", () => {});
  gemini(["API key test-key is invalid"], 400);
  const response = await ask(hello);
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /test-key/);
});

test("reads the Markdown that answers use", () => {
  assert.deepEqual(parseMarkdown("Use **sum** or `reduce`:\n- one\n```js\nlet a = 1;\n```\nDone"), [
    {
      type: "text",
      parts: [
        { type: "text", text: "Use " },
        { type: "bold", text: "sum" },
        { type: "text", text: " or " },
        { type: "code", text: "reduce" },
        { type: "text", text: ":\n• one" },
      ],
    },
    { type: "code", text: "let a = 1;" },
    { type: "text", parts: [{ type: "text", text: "Done" }] },
  ]);
});

test("shows code that is still being written", () => {
  assert.deepEqual(parseMarkdown("```js\nlet a"), [{ type: "code", text: "let a" }]);
});
