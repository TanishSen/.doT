/**
 * Splits a reply into blocks: { type: "code", text } or { type: "text", parts }.
 * Works on unfinished text too, because replies are shown while they arrive.
 */
export function parseMarkdown(source) {
  return source
    .split(/^```/m)
    .map((text, i) =>
      i % 2 === 1
        ? { type: "code", text: text.replace(/^[^\n]*\n?/, "").replace(/\n$/, "") } // drop the language name
        : { type: "text", parts: parseInline(text.trim()) },
    )
    .filter((block) => block.type === "code" || block.parts.length > 0);
}

function parseInline(text) {
  return text
    .replace(/^(\s*)[*-] /gm, "$1• ")
    .split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/)
    .filter(Boolean)
    .map((part) => {
      if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) return { type: "bold", text: part.slice(2, -2) };
      if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) return { type: "code", text: part.slice(1, -1) };
      return { type: "text", text: part };
    });
}

/** Everything goes in as text, never as HTML, so a reply can't run anything on the page. */
export function renderMarkdown(source) {
  const fragment = document.createDocumentFragment();
  for (const block of parseMarkdown(source)) {
    if (block.type === "code") {
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = block.text;
      pre.append(code);
      pre.tabIndex = 0; // so that long lines can be scrolled with the keyboard
      fragment.append(pre);
      continue;
    }
    const paragraph = document.createElement("p");
    for (const part of block.parts) {
      if (part.type === "text") paragraph.append(part.text);
      else {
        const element = document.createElement(part.type === "bold" ? "strong" : "code");
        element.textContent = part.text;
        paragraph.append(element);
      }
    }
    fragment.append(paragraph);
  }
  return fragment;
}
