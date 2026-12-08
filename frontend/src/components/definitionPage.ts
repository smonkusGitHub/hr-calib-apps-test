import {defaultDefinitions,type ContentTab,type Definition} from "../content";

export function definitionTab(definitions:Definition[]):ContentTab {
  const source=definitions.length ? definitions : defaultDefinitions;
  return {id:"definitions",label:"Rating definitions",blocks:[],page:{root:{props:{}},content:[
    {type:"Heading",props:{id:"definitions-heading",text:"Rating definitions",level:"h2",align:"left"}},
    {type:"Text",props:{id:"definitions-intro",body:"<p>Shared language for goals and overall performance. Use the five-point scale alongside the evidence for each employee.</p>"}},
    {type:"DefinitionMatrix",props:{id:"definitions-table",ratings:source.map(d=>({rating:String(d.v),label:d.label,definition:d.def_text,practice:d.practice,values:d.values,team:d.team,leadership:d.leadership,performance:d.performance}))}},
  ]}};
}

// Convert only the generated card layout; retain custom web-part pages.
export function upgradeDefinitionTab(tab:ContentTab):ContentTab {
 const parts=tab.page?.content;
 if(!parts || !parts.some(p=>p.type==='RatingDefinition') || parts.some(p=>!['Heading','Text','RatingDefinition'].includes(p.type)))return tab;
 const ratings=parts.filter(p=>p.type==='RatingDefinition').map(p=>{const {id,...rating}=p.props;return rating;});
 return {...tab,page:{...tab.page,root:tab.page?.root || {props:{}},content:[...parts.filter(p=>p.type!=='RatingDefinition'),{type:'DefinitionMatrix',props:{id:'definitions-table',ratings}}]}};
}
