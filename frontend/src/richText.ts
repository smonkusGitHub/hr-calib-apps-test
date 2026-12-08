import DOMPurify from "dompurify";

const tags = ["p", "div", "br", "span", "strong", "b", "em", "i", "u", "ul", "ol", "li", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6"];
const markup = /<\/?(?:p|div|br|span|strong|b|em|i|u|ul|ol|li|blockquote|h[1-6]|font|a|table|script|style|img|iframe|svg|math)(?:\s|\/?>)/i;
const encodedMarkup = /&lt;\/?(?:p|div|br|span|strong|b|em|i|u|ul|ol|li|blockquote|h[1-6]|font|a|table|script|style|img|iframe|svg|math)(?:\s|&gt;)/i;

function escape(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function decode(value: string): string {
  return DOMPurify.sanitize(value, { ALLOWED_TAGS: [], ALLOWED_ATTR: [], RETURN_DOM_FRAGMENT: true }).textContent || "";
}

/** Only the presentation changes; source strings and stored evidence stay intact. */
export function commentHtml(value?: string | null): string {
  let source = value || "";
  if (!markup.test(source) && encodedMarkup.test(source)) source = decode(source);
  if (!markup.test(source)) {
    // Escape angle brackets before decoding entities, preserving literal comparisons
    // and placeholders in ordinary text instead of treating them as HTML tags.
    return escape(decode(source.replaceAll("<", "&lt;").replaceAll(">", "&gt;")));
  }
  return DOMPurify.sanitize(source, { ALLOWED_TAGS: tags, ALLOWED_ATTR: [], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false });
}

/** Readable paragraphs and bullets for PDF, print and text-only report previews. */
export function commentText(value?: string | null): string {
  const fragment = document.createElement("div");
  fragment.innerHTML = commentHtml(value);
  function read(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent || "";
    if (!(node instanceof Element)) return "";
    const text = [...node.childNodes].map(read).join("");
    if (node.tagName === "BR") return "\n";
    if (node.tagName === "LI") return `\n• ${text.trim()}\n`;
    if (/^(P|DIV|UL|OL|BLOCKQUOTE|H[1-6])$/.test(node.tagName)) return `\n${text}\n`;
    return text;
  }
  return [...fragment.childNodes].map(read).join("").replaceAll("\u00a0", " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
