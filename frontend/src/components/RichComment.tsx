import { commentHtml, commentText } from "../richText";

export function RichComment({ value, fallback = "No comment was submitted." }: { value?: string | null; fallback?: string }) {
  const html = commentHtml(value);
  return commentText(value) ? <div className="rich-comment" dangerouslySetInnerHTML={{ __html: html }} /> : <div className="rich-comment">{fallback}</div>;
}
