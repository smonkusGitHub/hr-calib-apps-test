import { expect, it } from "vitest";
import { commentHtml, commentText } from "./richText";
import { goalEvidenceText } from "./extractFields";

it("formats rich-editor comments and preserves readable paragraphs, entities and bullets", () => {
  const source = '<div class="ewa-rteLine" style="height:auto"><font size="2"><p><b>Key achievement</b></p><ul><li>Amy&#39;s work &amp; results</li><li>Second outcome</li></ul></font></div>';
  const html = commentHtml(source);
  expect(html).toContain("<b>Key achievement</b>"); expect(html).toContain("<ul><li>");
  expect(html).not.toMatch(/class=|style=|font|size=/);
  const text = commentText(source);
  expect(text).toContain("Key achievement"); expect(text).toContain("• Amy's work & results"); expect(text).toContain("• Second outcome");
  expect(text).not.toMatch(/<\/?[a-z]|&#39;|&amp;/i);
});

it("never keeps scripts, event handlers, remote images or active embedded content", () => {
  const source = '<p onclick="alert(1)">Evidence</p><img src="https://example.com/track" onerror="alert(1)"><script>alert(1)</script><style>p{display:none}</style><iframe src="https://example.com"></iframe><a href="javascript:alert(1)">Link text</a>';
  const container = document.createElement("div"); container.innerHTML = commentHtml(source);
  expect(container.textContent).toBe("EvidenceLink text");
  expect(container.querySelector("script,style,img,iframe,a")).toBeNull();
  expect(container.querySelector("[onclick],[onerror],[src],[href],[style]")).toBeNull();
});

it("handles encoded editor markup while treating ordinary comparisons as literal text", () => {
  expect(commentText('&lt;p&gt;&lt;strong&gt;Success&lt;/strong&gt; &amp; outcomes&lt;/p&gt;')).toBe("Success & outcomes");
  expect(commentHtml('&lt;img src=x onerror=alert(1)&gt;')).toBe("");
  expect(commentText("Spend < 5 and > 2; use <target>.\nA &amp; B")).toBe("Spend < 5 and > 2; use <target>.\nA & B");
});

it("exports comment content without rich-editor HTML or encoded entities", () => {
  const evidence = goalEvidenceText({ objective_name: "Delivery", rating: 3, self_comment: "<p>Employee &amp; team</p><ul><li>First result</li></ul>", comments: "<div><b>Leader evidence</b></div>" });
  expect(evidence).toContain("Employee & team"); expect(evidence).toContain("• First result"); expect(evidence).toContain("Leader evidence");
  expect(evidence).not.toMatch(/<\/?[a-z]|&amp;/i);
});
