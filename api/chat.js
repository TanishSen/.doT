// POST /api/chat  { messages: [{ role: "user" | "model", text: string }] }
// Answers with the reply as plain text, streamed while Gemini writes it.
// The API key stays here on the server.

const DEFAULT_MODEL = "gemini-3.8-flash";
const MAX_MESSAGES = 20; // older ones are forgotten
const MAX_LENGTH = 4000;
const MAX_ANSWER = 20_000; // what is repeated of an earlier answer
const MAX_TOTAL = 60_000; // of the whole conversation, so a long one can't use up the quota

const INSTRUCTIONS =
  "You are .doT, a friendly assistant. Answer clearly and briefly. " +
  "You may use **bold**, `code`, lists and fenced code blocks, but no other Markdown.";

const fail = (status, error) => Response.json({ error }, { status });

/** Returns the conversation in Gemini's format, or null if it isn't one. */
export function toContents(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const recent = messages.slice(-MAX_MESSAGES);
  // A conversation has to start with the user.
  while (recent[0]?.role === "model") recent.shift();
  const valid = recent.every(
    (message) =>
      ["user", "model"].includes(message?.role) &&
      typeof message.text === "string" &&
      message.text.trim() !== "" &&
      (message.role === "model" || message.text.length <= MAX_LENGTH),
  );
  if (!valid || recent.at(-1)?.role !== "user") return null;
  const contents = recent.map(({ role, text }) => ({ role, parts: [{ text: text.slice(0, MAX_ANSWER) }] }));
  const size = () => contents.reduce((sum, { parts }) => sum + parts[0].text.length, 0);
  while (size() > MAX_TOTAL || contents[0].role === "model") contents.shift();
  return contents;
}

/** Turns Gemini's event stream into just the text. */
export function textFromEvents() {
  let buffer = "";
  const read = (line, controller) => {
    if (!line.startsWith("data:")) return;
    const { error, candidates } = JSON.parse(line.slice(5));
    if (error) {
      // Gemini can fail after it has started. Break the stream off, so half an answer isn't taken for a whole one.
      console.error("Gemini stopped:", error.code, error.message);
      throw new Error("Gemini stopped");
    }
    const parts = candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      if (part.text && !part.thought) controller.enqueue(part.text);
    }
  };
  return new TransformStream({
    transform(chunk, controller) {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) read(line, controller);
    },
    flush: (controller) => read(buffer, controller),
  });
}

export async function POST(request) {
  // Other websites may not spend this key. Browsers always send Origin with a POST.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) {
    return fail(403, "Please use the chat on its own page.");
  }

  const body = await request.json().catch(() => null);
  const contents = toContents(body?.messages);
  if (!contents) return fail(400, `Please write a message of at most ${MAX_LENGTH} characters.`);

  const { GEMINI_API_KEY, GEMINI_MODEL } = process.env;
  if (!GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is not set");
    return fail(503, "The chat isn't available right now.");
  }

  const model = encodeURIComponent(GEMINI_MODEL || DEFAULT_MODEL);
  let answer;
  try {
    answer = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: INSTRUCTIONS }] },
          contents,
          generationConfig: { maxOutputTokens: 4096 },
        }),
        signal: request.signal, // stop when the visitor leaves
      },
    );
  } catch (error) {
    console.error("Could not reach Gemini:", error.message);
    return fail(502, "The assistant can't be reached right now. Please try again.");
  }

  if (!answer.ok) {
    console.error(`Gemini answered ${answer.status}:`, (await answer.text()).slice(0, 500));
    if (answer.status === 429) return fail(429, "Too many questions at once. Please try again in a minute.");
    return fail(502, "The assistant couldn't answer. Please try again.");
  }

  const text = answer.body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(textFromEvents())
    .pipeThrough(new TextEncoderStream());
  return new Response(text, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
