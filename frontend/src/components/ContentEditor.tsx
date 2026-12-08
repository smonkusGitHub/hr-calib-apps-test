import {DefinitionsTableEditor} from "./DefinitionsTableEditor";
import {lazy,Suspense} from "react";
import type {Content,ContentTab} from "../content";
const PageEditor=lazy(()=>import("./AboutPageEditor").then(module=>({default:module.AboutPageEditor})));
export function ContentEditor(props:{initialTab?:ContentTab;kind:"about"|"definitions";onPublished?:(content:Content)=>void;onClose?:()=>void}){
  if(props.kind === "definitions")return <DefinitionsTableEditor onClose={props.onClose} onPublished={props.onPublished}/>;
  const initialTab=props.initialTab || {id:"intro",label:"Introduction",blocks:[]};
  return <section className="content-editor"><Suspense fallback={<p role="status">Opening page editor…</p>}><PageEditor initialTab={initialTab} contentKey={props.kind} onPublished={props.onPublished} onClose={props.onClose}/></Suspense></section>;
}
