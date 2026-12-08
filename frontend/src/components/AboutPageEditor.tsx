import { definitionTab, upgradeDefinitionTab } from "./definitionPage";
import { applyDefinitions, defaultDefinitions } from "../content";
import { useEffect, useRef, useState } from "react";
import { Puck, usePuck, type Data } from "@puckeditor/core";
import "@puckeditor/core/puck.css";
import { apiRequest } from "../api";
import type { Content, ContentTab } from "../content";
import { AboutPage, aboutParts, pageForTab } from "./aboutParts";
import { createPortal } from "react-dom";

export function AboutPageEditor({ initialTab, onPublished, onClose, pageActionsTarget, onDraftChange, contentKey = "about" }: { contentKey?: "about" | "definitions"; initialTab: ContentTab; pageActionsTarget?: HTMLElement | null; onDraftChange?: (tabs: ContentTab[], selected: string) => void; onPublished?: (content: Content, selectedId: string) => void; onClose?: () => void }) {
  const [draft, setDraft] = useState<Content | null>(null);
  const [selected, setSelected] = useState(initialTab.id);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const [preview,setPreview] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [reload, setReload] = useState(0);
  const latest = useRef<Data | null>(null);
  const current = draft?.tabs.find(t => t.id === selected);
  useEffect(() => {
    let alive = true; const abort = new AbortController(); setError("");
    apiRequest(`/content/${contentKey}`, { signal: abort.signal }).then(r => r.json()).then((content: Content) => {
      if (!alive) return;
      if (!Array.isArray(content.tabs) || !Number.isInteger(content.revision)) throw new Error("The server returned an invalid page. Reload to try again.");
      const definitions = contentKey === "definitions" && !content.definitions.length ? defaultDefinitions.map(d=>({...d})) : content.definitions;
      const starter = contentKey === "definitions" ? definitionTab(definitions) : initialTab;
      const tabs = content.tabs.some(t => t.id === initialTab.id) ? content.tabs : [...content.tabs, starter];
      setDraft({ ...content, definitions, tabs:contentKey === "definitions" ? tabs.map(upgradeDefinitionTab) : tabs }); setSelected(initialTab.id); latest.current = null; setDirty(false);
    }).catch(e => { if (alive) setError(e.message); });
    return () => { alive = false; abort.abort(); };
  }, [reload, initialTab.id, contentKey]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function change(data: Data) {
    latest.current = data;
    setDraft(old => old && ({ ...old, tabs: old.tabs.map(tab => tab.id === selected ? { ...tab, page: data } : tab) }));
    setDirty(true); setStatus("");
  }
  async function publish(data = latest.current || (current ? pageForTab(current) : null)) {
    if (!draft || !current || !data || busy) return;
    setBusy(true); setError(""); setStatus("");
    const body = { ...draft, tabs: draft.tabs.map(tab => tab.id === selected ? { ...tab, page: pageForTab({ ...tab, page: data }) } : tab) };
    try {
      const saved: Content = await (await apiRequest(`/content/${contentKey}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
      if (contentKey === "definitions") {applyDefinitions(saved.definitions);window.dispatchEvent(new Event("definitions-published"));}
      setDraft(saved); setDirty(false); setConfirmClose(false); onPublished?.(saved, selected); setStatus("Saved. Your changes are visible on this page.");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  useEffect(() => { if (draft) onDraftChange?.(draft.tabs, selected); }, [draft, selected, onDraftChange]);
  function addTab() {
    if (!draft || draft.tabs.length >= 20) return;
    const tab: ContentTab = { id: `tab-${Date.now()}`, label: "New page", blocks: [], page: { root: { props: {} }, content: [] } };
    setDraft({ ...draft, tabs: [...draft.tabs, tab] }); setSelected(tab.id); latest.current = null; setDirty(true);
  }
  return <section className={`inline-page-editor${busy ? " is-publishing" : ""}${preview ? " is-previewing" : ""}`} aria-label={contentKey === "definitions" ? "Edit definitions page" : "Edit this About page"}>
    {draft && pageActionsTarget ? createPortal(<button className="about-tab about-add-page" disabled={busy || draft.tabs.length >= 20} onClick={addTab}>+ Add page</button>, pageActionsTarget) : null}
    {confirmClose ? <div className="page-builder-notice" role="alert">You have unsaved changes.<button className="ghost" onClick={() => setConfirmClose(false)}>Keep editing</button><button className="ghost" onClick={() => void publish()}>Save page</button><button className="ghost" onClick={onClose}>Discard changes</button></div> : null}
    {error ? <div className="page-builder-notice error" role="alert">{error}<button className="ghost" onClick={() => setReload(v => v + 1)}>Reload saved page</button></div> : null}
    {status ? <div className="page-builder-notice" role="status">{status}</div> : null}
    {!draft || !current ? !error ? <p role="status">Loading editing tools…</p> : null : <Puck key={current.id} config={aboutParts} data={pageForTab(current)} iframe={{ enabled: false }} onChange={change}>
      <div className="editor-workspace"><InlineTools busy={busy} dirty={dirty} title={current.label} onSave={() => void publish()} onDone={() => dirty ? setConfirmClose(true) : onClose?.()} preview={preview} onPreview={()=>setPreview(v=>!v)} canClose={!!onClose} onTitle={label => { setDraft({ ...draft, tabs: draft.tabs.map(t => t.id === selected ? { ...t, label } : t) }); setDirty(true); }} />
      <article className="about-panel inline-edit-canvas" aria-label="Page content — click to edit">{preview ? <AboutPage tab={{...current,page:latest.current || current.page}}/> : <Puck.Preview />}</article>
      </div>
    </Puck>}
  </section>;
}

function InlineTools({ busy, dirty, title, onSave, onDone, onTitle, canClose, preview, onPreview }: {
  preview:boolean; onPreview:()=>void; canClose: boolean; busy: boolean; dirty: boolean; title: string; onSave: () => void; onDone: () => void;
  onTitle: (title: string) => void;
}) {
  const { selectedItem, history } = usePuck();
  const [panel, setPanel] = useState<"parts" | "properties">("parts");
  useEffect(() => { if (selectedItem) { setPanel("properties"); } }, [selectedItem?.props.id]);
  return <>
    <div className="inline-edit-toolbar" aria-label="Page editing tools">
      <button className="ghost" disabled={!history.hasPast || busy} onClick={history.back}>Undo</button><button className="ghost" disabled={!history.hasFuture || busy} onClick={history.forward}>Redo</button>
      <button className="ghost" aria-pressed={preview} onClick={onPreview}>{preview ? "Back to editing" : "Preview"}</button><span className="inline-edit-status">{dirty ? "Unsaved changes" : "Changes saved"}</span>
      <button className="primary" disabled={busy || !title.trim()} onClick={onSave}>{busy ? "Saving…" : "Save page"}</button>{canClose ? <button className="ghost" onClick={onDone}>Done editing</button> : null}
    </div>
    <aside className="inline-webpart-drawer" aria-label="Web parts and properties">
      <header><strong>Page tools</strong></header>
      <label className="inline-page-name">Page name<input aria-label="Page name" value={title} maxLength={80} disabled={busy} onChange={e => onTitle(e.target.value)} /></label>
      <div className="inline-drawer-tabs"><button aria-pressed={panel === "parts"} onClick={() => setPanel("parts")}>Add web parts</button><button aria-pressed={panel === "properties"} onClick={() => setPanel("properties")}>Properties</button></div>
      <p className="inline-drawer-hint">{panel === "parts" ? "Drag a part onto the page. Drag existing parts into position; click text to edit it." : "Click a part on the page to edit its settings. Text can be edited directly on the page."}</p>
      {panel === "parts" ? <Puck.Components /> : selectedItem ? <Puck.Fields /> : <p>Select a web part on the page.</p>}
    </aside>
  </>;
}
