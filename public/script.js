import { renderMarkdown } from "./markdown.js";

const $ = (id) => document.getElementById(id);
const form = $("form");
const prompt = $("prompt");
const chat = $("chat");
const send = $("send");
const REMEMBERED = 20; // how many messages the server looks at
const SENDERS = { user: "You:", model: ".doT:", error: "Problem:" };

/** The conversation so far: { role: "user" | "model", text }. Kept until the tab is closed. */
let messages = [];
let request = null; // the AbortController of the answer being written

function save() {
  try {
    sessionStorage.setItem("messages", JSON.stringify(messages));
  } catch {
    // Storage is full or blocked; the chat still works.
  }
}

function addMessage(role, text = "") {
  const item = $("message").content.cloneNode(true).querySelector("li");
  item.classList.add(role);
  item.querySelector(".sender").textContent = SENDERS[role];
  const show = (value) => {
    if (role === "model") item.querySelector(".content").replaceChildren(renderMarkdown(value));
    else {
      const paragraph = document.createElement("p");
      paragraph.textContent = value;
      item.querySelector(".content").replaceChildren(paragraph);
    }
  };
  const finish = (value) => {
    const copy = item.querySelector(".copy");
    copy.hidden = role !== "model" || !value;
    copy.onclick = async () => {
      await navigator.clipboard.writeText(value);
      announce("Copied");
    };
  };
  if (text) {
    show(text);
    finish(text);
  }
  chat.append(item);
  $("welcome").hidden = true;
  return { item, show, finish };
}

function announce(text) {
  $("status").textContent = text;
}

function setBusy(busy) {
  send.setAttribute("aria-label", busy ? "Stop" : "Send");
  send.querySelector("use").setAttribute("href", busy ? "#icon-stop" : "#icon-send");
}

const nearBottom = () => innerHeight + scrollY > document.body.scrollHeight - 120;
const toBottom = () => scrollTo(0, document.body.scrollHeight);

async function ask(text) {
  messages.push({ role: "user", text });
  save();
  const question = addMessage("user", text).item;
  const { item, show, finish } = addMessage("model");
  item.classList.add("waiting");
  toBottom();

  const controller = new AbortController();
  request = controller;
  setBusy(true);
  announce(".doT is writing");
  let answer = "";
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: messages.slice(-REMEMBERED) }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(body?.error ?? "Something went wrong. Please try again.");
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      const follow = nearBottom();
      answer += part.value;
      item.classList.remove("waiting");
      show(answer);
      if (follow) toBottom();
    }
    if (!answer.trim()) throw new Error("No answer came back. Try asking in another way.");
  } catch (error) {
    if (chat.contains(item) && !controller.signal.aborted) {
      answer = ""; // half an answer is not one
      const message = error instanceof TypeError ? "The connection was lost. Please try again." : error.message;
      addMessage("error", message);
      announce(message);
    }
  }

  // Cleared while it was being written
  if (!chat.contains(item)) return;
  item.classList.remove("waiting");
  if (answer.trim()) {
    messages.push({ role: "model", text: answer });
    finish(answer);
    announce(`.doT: ${item.querySelector(".content").innerText}`); // innerText keeps the breaks between blocks
  } else {
    // Without an answer the question is not part of the conversation. Give it back to try again.
    item.remove();
    question.remove();
    messages.pop();
    $("welcome").hidden = chat.children.length > 0;
    prompt.value ||= text;
  }
  save();
  request = null;
  setBusy(false);
  if (nearBottom()) toBottom();
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (request) {
    request.abort();
    return;
  }
  const text = prompt.value.trim();
  if (!text) return;
  prompt.value = "";
  ask(text);
});

prompt.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  if (!request) form.requestSubmit();
});

for (const button of document.querySelectorAll(".suggestions button")) {
  button.addEventListener("click", () => {
    ask(button.textContent.trim());
    prompt.focus();
  });
}

$("theme-button").addEventListener("click", () => {
  const { dataset } = document.documentElement;
  dataset.theme = dataset.theme === "light" ? "dark" : "light";
  localStorage.setItem("theme", dataset.theme);
});

$("clear-button").addEventListener("click", () => {
  request?.abort();
  request = null;
  setBusy(false);
  messages = [];
  save();
  chat.replaceChildren();
  $("welcome").hidden = false;
  announce("Conversation cleared");
  prompt.focus();
});

try {
  messages = JSON.parse(sessionStorage.getItem("messages")) ?? [];
} catch {
  messages = [];
}
for (const { role, text } of messages) addMessage(role, text);
if (messages.length > 0) toBottom();
