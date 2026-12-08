import React,{act} from "react";
import {createRoot} from "react-dom/client";
import {expect,it,vi} from "vitest";
import {ThemeSettings} from "./ThemeSettings";
import {DEFAULT_THEME,applyTheme,themeContrastIssues} from "../theme";
const api=vi.hoisted(()=>vi.fn());
vi.mock('../api',()=>({apiRequest:api}));
it('previews shared tokens, saves explicitly and restores the saved colours on leaving',async()=>{
 (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
 api.mockImplementation(async(_path:string,options?:RequestInit)=>new Response(JSON.stringify(options?.method==='PUT'?{...JSON.parse(String(options.body)),revision:1}:{revision:0,colors:DEFAULT_THEME})));
 applyTheme(DEFAULT_THEME);
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
 await act(async()=>root.render(<ThemeSettings/>));
 expect(themeContrastIssues(DEFAULT_THEME)).toHaveLength(0);
 const input=host.querySelector<HTMLInputElement>('[aria-label="Highlight background"]')!;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'#e9f1ff');input.dispatchEvent(new Event('input',{bubbles:true}))});
 expect(api.mock.calls.filter(c=>c[1]?.method==='PUT')).toHaveLength(0);
 const preview=host.querySelector<HTMLElement>('.theme-preview-canvas')!;
 expect(preview.style.getPropertyValue('--theme-change-background')).toBe('#e9f1ff');
 expect(document.documentElement.style.getPropertyValue('--theme-change-background')).toBe(DEFAULT_THEME.changeBackground);
 await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('[aria-label="Preview view"] button')].find(b=>b.textContent==='Details')!.click());
 expect(preview.getAttribute('data-preview-view')).toBe('details');expect(preview.textContent).toContain('Rationale recorded');
 await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('[aria-label="Preview view"] button')].find(b=>b.textContent==='Controls')!.click());
 expect(preview.getAttribute('data-preview-view')).toBe('controls');expect(preview.textContent).toContain('Apply filters');
 expect(document.documentElement.style.getPropertyValue('--theme-change-background')).toBe(DEFAULT_THEME.changeBackground);
 await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Preview throughout app')!.click());
 expect(document.documentElement.style.getPropertyValue('--theme-change-background')).toBe('#e9f1ff');
 await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Save theme')!.click());
 const saved=api.mock.calls.find(c=>c[1]?.method==='PUT')!;
 expect(JSON.parse(String(saved[1].body)).colors.changeBackground).toBe('#e9f1ff');
 expect(host.textContent).toContain('Theme saved for everyone.');
 await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Restore defaults')!.click());
 await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Preview throughout app')!.click());
 expect(document.documentElement.style.getPropertyValue('--theme-change-background')).toBe(DEFAULT_THEME.changeBackground);
 await act(async()=>root.unmount());
 expect(document.documentElement.style.getPropertyValue('--theme-change-background')).toBe('#e9f1ff');
 }finally{host.remove();applyTheme(DEFAULT_THEME);localStorage.clear()}
});

it('selects a preset in the live pane without changing the app until saved or explicitly previewed',async()=>{
 (globalThis as unknown as {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
 api.mockClear();api.mockImplementation(async()=>new Response(JSON.stringify({revision:0,colors:DEFAULT_THEME})));
 applyTheme(DEFAULT_THEME);
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
 await act(async()=>root.render(<ThemeSettings/>));
 const picker=()=>host.querySelector<HTMLButtonElement>('[aria-label="Theme preset"]')!;
 expect(picker().textContent).toContain('CPA');
 await act(async()=>picker().click());
 await act(async()=>[...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(b=>b.textContent==='Professional')!.click());
 expect(host.querySelector<HTMLInputElement>('[aria-label="Primary controls"]')!.value).toBe('#16324f');
 expect(host.querySelector<HTMLElement>('.theme-preview-canvas')!.style.getPropertyValue('--theme-primary')).toBe('#16324F');
 expect(document.documentElement.style.getPropertyValue('--theme-primary')).toBe(DEFAULT_THEME.primary);
 expect(api.mock.calls.some(c=>c[1]?.method==='PUT')).toBe(false);
 const colour=host.querySelector<HTMLInputElement>('[aria-label="Highlight background"]')!;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(colour,'#e9f1ff');colour.dispatchEvent(new Event('input',{bubbles:true}))});
 expect(picker().textContent).toContain('Custom colours');
 await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('.theme-actions button')].find(b=>b.textContent==='Cancel')!.click());
 expect(picker().textContent).toContain('CPA');
 }finally{await act(async()=>root.unmount());host.remove();applyTheme(DEFAULT_THEME)}
});
