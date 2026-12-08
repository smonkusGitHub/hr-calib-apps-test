import defaults from "../../backend/app/theme_defaults.json";
import {useEffect,useState} from "react";
import {apiRequest} from "./api";
import {SCALE,CAT_COLORS} from "./constants";
export const DEFAULT_THEME=defaults;
export type ThemeColors=typeof defaults;
export type Theme={revision:number;colors:ThemeColors};
const cssKey=(key:string)=>'--theme-'+key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
let current:ThemeColors={...defaults};
export const currentTheme=()=>({...current});
export function validTheme(colors:unknown):colors is ThemeColors{return !!colors&&typeof colors==='object'&&Object.keys(defaults).every(key=>/^#[0-9a-f]{6}$/i.test((colors as Record<string,string>)[key]||''))}
function luminance(color:string){const rgb=color.slice(1).match(/../g)!.map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722}
export function readableInk(color:string){return luminance(color)>.179?'#090D46':'#FFFFFF'}
export function themeContrastIssues(colors:ThemeColors):string[]{
 const pairs:[keyof ThemeColors,keyof ThemeColors,string][]=[['text','surface','Main text and main surfaces'],['text','canvas','Main text and page background'],['text','surfaceMuted','Main text and secondary surfaces'],['mutedText','surface','Secondary text and main surfaces'],['mutedText','canvas','Secondary text and page background'],['accent','surface','Links and main surfaces'],['mutedText','surfaceMuted','Secondary text and secondary surfaces'],['primaryText','primary','Selected control text and primary controls'],['changeText','changeBackground','Highlight text and highlight background']];
 return pairs.filter(([a,b])=>{const x=luminance(colors[a]),y=luminance(colors[b]);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)<4.5}).map(([, ,label])=>`${label} need more contrast.`);
}
export function applyTheme(colors:ThemeColors){
 current={...colors};for(const [key,value] of Object.entries(colors))document.documentElement.style.setProperty(cssKey(key),value);
 document.documentElement.style.setProperty('--theme-on-primary',readableInk(colors.primary));
 for(const point of SCALE){const color=colors[`rating${point.v}` as keyof ThemeColors];point.color=color;point.ink=readableInk(color);point.soft=`#${[0,1,2].map(i=>Math.round(parseInt(color.slice(1+i*2,3+i*2),16)*.1+255*.9).toString(16).padStart(2,'0')).join('')}`}
 CAT_COLORS.splice(0,CAT_COLORS.length,colors.accent,colors.rating4,colors.rating5,'#00BAB5',colors.primary,'#F59419',colors.rating1);
 window.dispatchEvent(new Event('theme-updated'));
}
export function publishTheme(colors:ThemeColors){applyTheme(colors);try{localStorage.setItem('cpaCalibration.theme',JSON.stringify(colors))}catch{/* Shared server settings remain saved. */}}
export function useTheme(){
 const [,refresh]=useState(0);
 useEffect(()=>{
  let alive=true;
  apiRequest('/settings/theme').then(r=>r.json()).then((data:Theme)=>{if(alive&&validTheme(data.colors))applyTheme(data.colors)}).catch(()=>{});
  const update=()=>refresh(n=>n+1);
  const storage=(e:StorageEvent)=>{
   if(e.key==='cpaCalibration.theme'&&e.newValue){try{const colors=JSON.parse(e.newValue);if(validTheme(colors))applyTheme(colors)}catch{/* Ignore invalid local data. */}}
  };
  window.addEventListener('theme-updated',update);window.addEventListener('storage',storage);
  return()=>{alive=false;window.removeEventListener('theme-updated',update);window.removeEventListener('storage',storage)};
 },[]);
}
export function themeChartColor(value:string):string{
 const map:Record<string,string>={'#090d46':current.primary,'#121044':current.primary,'#0a5cc7':current.accent,'#4259ca':current.accent,'#405dc8':current.accent,'#7b868c':current.mutedText,'#ffffff':current.surface,'#fff':current.surface,'#f8f9fa':current.surfaceMuted,'#f1f3f5':current.canvas,'#edeff1':current.border};
 return map[value.toLowerCase()]||value.replace(/var\((--theme-[a-z0-9-]+)\)/g,(_,key)=>getComputedStyle(document.documentElement).getPropertyValue(key).trim());
}
