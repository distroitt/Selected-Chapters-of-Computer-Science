import React from "react";

// Only render text and known elements. Model output never becomes raw HTML.
function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|\x60[^\x60]+\x60)/g).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("**") || part.startsWith("__"))
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
    return <code key={i}>{part.slice(1, -1)}</code>;
  });
}

function blocks(text) {
  // Some models put numbered, bold labels on a single line.
  const lines = text.replace(/[ \t]+(?=\d{1,2}[.)] +\*\*)/g, "\n").split(/\r?\n/);
  const result = [];
  let list;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const item = line.match(/^(?:(\d{1,3})[.)]|[-*+•])\s+(.+)$/);
    if (item) {
      const type = item[1] ? "ol" : "ul";
      if (list?.type !== type) {
        list = { type, items: [], start: item[1] };
        result.push(list);
      }
      list.items.push(item[2]);
    } else {
      list = null;
      const heading = line.match(/^#{1,6}\s+(.+)$/);
      result.push({ type: heading ? "h3" : "p", text: heading?.[1] || line });
    }
  }
  return result;
}

export default function Answer({ text }) {
  return (
    <div className="consultation-answer">
      <h2>Ответ консультанта</h2>
      {blocks(text).map(({ type: Tag, items, start, text }, i) => (
        <Tag key={i} start={start}>
          {items ? items.map((item, j) => <li key={j}>{inline(item)}</li>) : inline(text)}
        </Tag>
      ))}
    </div>
  );
}
