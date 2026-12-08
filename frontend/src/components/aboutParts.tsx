import { DefinitionMatrix, RatingDefinitionPart, type RatingDefinitionProps } from "./RatingDefinitionPart";
import { lazy, Suspense, useState } from "react";
import { Render } from "@puckeditor/core/rsc";
import type { Config, Data, RichText, Slot } from "@puckeditor/core";
import DOMPurify from "dompurify";
import type { ContentTab } from "../content";
import { GuideIllustration, illustrationLabels, type IllustrationVariant } from "./GuideIllustration";
import { IMAGE_ACCEPT, readImageFile } from "../imageFiles";

type Parts = {
  DefinitionMatrix: {ratings:RatingDefinitionProps[];headings?:Record<string,string>};
  RatingDefinition: RatingDefinitionProps;
  Heading: { text: string; level: "h2" | "h3" | "h4"; align: "left" | "center" };
  Text: { body: RichText };
  Image: { image: string; caption: string; width?: number; align?: "left" | "center" | "right"; height?: number; fit?: "contain" | "cover" };
  Illustration: { variant: IllustrationVariant; width?: number; align?: "left" | "center" | "right" };
  Callout: { title: string; body: RichText; tone: "info" | "success" | "warning" };
  Columns: { left: Slot; right: Slot; ratio: "equal" | "wide-left" | "wide-right" };
  Section: { content: Slot; tone: "plain" | "soft" };
  Divider: { label: string };
  Spacer: { height: number };
  Button: { label: string; url: string };
  Accordion: { title: string; body: RichText };
  Table: { rows: { cells: string }[] };
};
const InlineHeading = lazy(() => import("./InlineHeading"));

function ImagePicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [error, setError] = useState("");
  const load = async (file?: File) => { if (!file) return; try { onChange(await readImageFile(file)); setError(""); } catch (e) { setError((e as Error).message); } };
  return <div className="webpart-image-picker" onDragOver={e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); e.stopPropagation(); void load(e.dataTransfer.files[0]); } }}>
    <label>Upload or replace image<input type="file" accept={IMAGE_ACCEPT} onChange={e => { void load(e.target.files?.[0]); e.target.value = ""; }} /></label>
    {error ? <p role="alert">{error}</p> : null}{value ? <><img src={value} alt="Selected image" /><button type="button" onClick={() => onChange("")}>Remove image</button></> : <p>Choose a file or drop it here. PNG, JPEG, WebP or GIF · up to 5 MB.</p>}
  </div>;
}
const rich = { type: "richtext", contentEditable: true } as const;
const safeUrl = (url: string) => /^(https:\/\/|#[\w-])/.test(url) ? url : "#";
const placementFields = {
  width: { type: "number" as const, label: "Width (%)", min: 10, max: 100, step: 5 },
  align: { type: "radio" as const, label: "Placement", options: [{ label: "Left", value: "left" }, { label: "Centre", value: "center" }, { label: "Right", value: "right" }] },
};
const placement = (width = 100, align = "center") => ({ width: `${Math.max(10, Math.min(100, width))}%`, marginLeft: align === "left" ? 0 : "auto", marginRight: align === "right" ? 0 : "auto" });
export const aboutParts: Config<Parts> = {
  categories: {
    writing: { title: "Text and guidance", components: ["Heading", "Text", "Callout", "Accordion", "DefinitionMatrix", "RatingDefinition"] },
    media: { title: "Media and links", components: ["Image", "Illustration", "Button"] },
    layout: { title: "Page layout", components: ["Section", "Columns", "Table", "Divider", "Spacer"] },
  },
  root: { fields: {}, render: ({ children }) => <div className="webpart-page">{children}</div> },
  components: {
    DefinitionMatrix: {label:"Rating definitions table",fields:{ratings:{type:"array",label:"Rating columns",getItemSummary:r=>`${r.rating} ${r.label}`,arrayFields:{rating:{type:"select",options:[1,2,3,4,5].map(v=>({label:String(v),value:String(v)}))},label:{type:"text"},definition:{type:"textarea"},practice:{type:"textarea"},values:{type:"textarea"},team:{type:"textarea"},leadership:{type:"textarea"},performance:{type:"textarea"}}}},defaultProps:{ratings:[]},render:props=><DefinitionMatrix {...props}/>},
    RatingDefinition: {label:"Rating definition", fields:{
      rating:{type:"select",label:"Rating",options:[1,2,3,4,5].map(v=>({label:String(v),value:String(v)}))},
      label:{type:"text",label:"Rating label"},definition:{type:"textarea",label:"Definition"},practice:{type:"textarea",label:"General guidance"},
      values:{type:"textarea",label:"Values guidance"},team:{type:"textarea",label:"Team guidance"},leadership:{type:"textarea",label:"Leadership guidance"},performance:{type:"textarea",label:"Performance guidance"}
    },defaultProps:{rating:"3",label:"Performing",definition:"",practice:"",values:"",team:"",leadership:"",performance:""},render:props=><RatingDefinitionPart {...props}/>},
    Heading: {
      label: "Heading", fields: { text: { type: "text", label: "Heading" }, level: { type: "select", options: [{ label: "Large", value: "h2" }, { label: "Medium", value: "h3" }, { label: "Small", value: "h4" }] }, align: { type: "radio", options: [{ label: "Left", value: "left" }, { label: "Centre", value: "center" }] } },
      defaultProps: { text: "New heading", level: "h2", align: "left" },
      render: ({ id, text, level: Tag, align, puck }) => <Tag style={{ textAlign: align }}>{puck.isEditing ? <Suspense fallback={text}><InlineHeading id={id} value={text} /></Suspense> : text}</Tag>,
    },
    Text: { label: "Text", fields: { body: { ...rich, label: "Text" } }, defaultProps: { body: "<p>Write your guidance here.</p>" }, render: ({ body }) => <div className="webpart-richtext">{body}</div> },
    Image: { label: "Image", fields: { image: { type: "custom", label: "Image file", render: props => <ImagePicker value={props.value || ""} onChange={props.onChange} /> }, caption: { type: "text", label: "Description and caption" }, ...placementFields, height: { type: "number", label: "Height in pixels (0 = original proportions)", min: 0, max: 1200, step: 20 }, fit: { type: "select", label: "Image fit", options: [{ label: "Show whole image", value: "contain" }, { label: "Crop to frame", value: "cover" }] } }, defaultProps: { image: "", caption: "", width: 100, align: "center", height: 0, fit: "contain" }, render: ({ image, caption, width, align, height, fit }) => <figure className="webpart-image" style={placement(width, align)}>{image ? <img src={image} alt={caption} style={{ width: "100%", height: height ? `${height}px` : "auto", objectFit: fit || "contain", maxHeight: "none" }} /> : <div className="webpart-image-empty">Select this image and choose a file in Properties</div>}{caption ? <figcaption>{caption}</figcaption> : null}</figure> },
    Illustration: { label: "Guide illustration", fields: { variant: { type: "select", label: "Illustration", options: Object.entries(illustrationLabels).map(([value, label]) => ({ value, label })) }, ...placementFields }, defaultProps: { variant: "kanban", width: 100, align: "center" }, render: ({ variant, width, align }) => <div className="webpart-illustration" style={placement(width, align)}><GuideIllustration variant={variant} /></div> },
    Callout: { label: "Callout", fields: { title: { type: "text", label: "Title" }, body: { ...rich, label: "Message" }, tone: { type: "select", options: [{ label: "Information", value: "info" }, { label: "Success", value: "success" }, { label: "Attention", value: "warning" }] } }, defaultProps: { title: "Keep in mind", body: "<p>Add an important reminder.</p>", tone: "info" }, render: ({ title, body, tone }) => <aside className={`webpart-callout webpart-callout-${tone}`}><strong>{title}</strong><div>{body}</div></aside> },
    Columns: { label: "Two columns", fields: { left: { type: "slot" }, right: { type: "slot" }, ratio: { type: "select", options: [{ label: "Equal columns", value: "equal" }, { label: "Wider left", value: "wide-left" }, { label: "Wider right", value: "wide-right" }] } }, defaultProps: { left: [], right: [], ratio: "equal" }, render: ({ left: Left, right: Right, ratio }) => <div className={`webpart-columns webpart-columns-${ratio}`}><Left minEmptyHeight={100} /><Right minEmptyHeight={100} /></div> },
    Section: { label: "Section", fields: { content: { type: "slot" }, tone: { type: "radio", options: [{ label: "Plain", value: "plain" }, { label: "Soft background", value: "soft" }] } }, defaultProps: { content: [], tone: "soft" }, render: ({ content: Content, tone }) => <section className={`webpart-section webpart-section-${tone}`}><Content minEmptyHeight={100} /></section> },
    Divider: { label: "Divider", fields: { label: { type: "text", label: "Optional label" } }, defaultProps: { label: "" }, render: ({ label }) => <div className="webpart-divider">{label ? <span>{label}</span> : null}<hr /></div> },
    Spacer: { label: "Space", fields: { height: { type: "number", label: "Height", min: 8, max: 120, step: 8 } }, defaultProps: { height: 24 }, render: ({ height }) => <div style={{ height: Math.min(120, Math.max(8, height)) }} aria-hidden="true" /> },
    Button: { label: "Link button", fields: { label: { type: "text", label: "Button text" }, url: { type: "text", label: "Link (https:// or #anchor)" } }, defaultProps: { label: "Learn more", url: "https://www.cpaaustralia.com.au" }, render: ({ label, url, puck }) => <a className="webpart-button" href={safeUrl(url)} onClick={e => { if (puck.isEditing) e.preventDefault(); }}>{label}</a> },
    Accordion: { label: "Expandable guidance", fields: { title: { type: "text", label: "Title" }, body: { ...rich, label: "Details" } }, defaultProps: { title: "More information", body: "<p>Add supporting detail.</p>" }, render: ({ title, body, puck }) => <details className="webpart-accordion" open={puck.isEditing || undefined}><summary>{title}</summary><div>{body}</div></details> },
    Table: { label: "Table", fields: { rows: { type: "array", label: "Rows", arrayFields: { cells: { type: "textarea", label: "Cells (separate with |)" } }, getItemSummary: row => row.cells || "New row", defaultItemProps: { cells: "Cell | Cell" } } }, defaultProps: { rows: [{ cells: "Heading | Heading" }, { cells: "Value | Value" }] }, render: ({ rows }) => <div className="webpart-table"><table><tbody>{rows.map((row, i) => <tr key={i}>{row.cells.split("|").map((text, j) => i === 0 ? <th key={j}>{text.trim()}</th> : <td key={j}>{text.trim()}</td>)}</tr>)}</tbody></table></div> },
  },
};

export function pageForTab(tab: ContentTab): Data<Parts> {
  const page = tab.page || { root: { props: {} }, content: tab.blocks.map((b, i) => {
    const id = `legacy-${tab.id}-${i}`;
    const escaped = b.text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\n", "<br>");
    return b.kind === "heading" ? { type: "Heading", props: { id, text: b.text, level: "h2", align: "left" } } : b.kind === "image" ? { type: "Image", props: { id, image: b.image, caption: b.text } } : b.kind === "callout" ? { type: "Callout", props: { id, title: "", body: `<p>${escaped}</p>`, tone: "info" } } : { type: "Text", props: { id, body: `<p>${escaped}</p>` } };
  }) };
  // Sanitize stored rich text before handing it to the editor or published renderer.
  return JSON.parse(JSON.stringify(page, (key, value) => key === "body" && typeof value === "string" ? DOMPurify.sanitize(value, { ALLOWED_TAGS: ["p", "br", "strong", "em", "u", "s", "ul", "ol", "li", "blockquote", "h2", "h3", "h4", "a"], ALLOWED_ATTR: ["href", "target", "rel"] }) : value));
}
export function AboutPage({ tab }: { tab: ContentTab }) { return <Render config={aboutParts} data={pageForTab(tab)} />; }

/** Convert only the displayed guide article, preserving lists, emphasis and tables. */
export function captureGuide(article: HTMLElement): Data {
  const selector = "h1,h2,h3,h4,p,ul,ol,table,blockquote,figure,img,[data-guide-illustration]";
  const nodes = Array.from(article.querySelectorAll<HTMLElement>(selector)).filter(node => !node.parentElement?.closest(selector) && !node.closest('[aria-hidden="true"]'));
  return { root: { props: {} }, content: nodes.map((node, i) => {
    const id = `guide-${i}`;
    const variant = node.dataset.guideIllustration;
    if (variant && variant in illustrationLabels) return { type: "Illustration", props: { id, variant, width: 100, align: "center" } };
    if (node.tagName === "IMG" || node.tagName === "FIGURE") {
      const image = node.tagName === "IMG" ? node as HTMLImageElement : node.querySelector("img");
      if (image) return { type: "Image", props: { id, image: image.getAttribute("src") || "", caption: node.querySelector("figcaption")?.textContent || image.alt || "", width: 100, align: "center", height: 0, fit: "contain" } };
    }
    if (/^H[1-4]$/.test(node.tagName)) return { type: "Heading", props: { id, text: node.textContent || "", level: node.tagName === "H1" ? "h2" : node.tagName.toLowerCase(), align: "left" } };
    if (node.tagName === "BLOCKQUOTE") return { type: "Callout", props: { id, title: "", body: DOMPurify.sanitize(node.innerHTML), tone: "info" } };
    if (node.tagName === "TABLE") return { type: "Table", props: { id, rows: Array.from(node.querySelectorAll("tr")).map(row => ({ cells: Array.from(row.querySelectorAll("th,td")).map(cell => cell.textContent || "").join(" | ") })) } };
    return { type: "Text", props: { id, body: DOMPurify.sanitize(node.outerHTML, { ALLOWED_TAGS: ["p", "br", "strong", "em", "ul", "ol", "li", "span"], ALLOWED_ATTR: [] }) } };
  }) };
}
