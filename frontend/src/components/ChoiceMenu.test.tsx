import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ChoiceMenu } from "./ChoiceMenu";
it("searches fields, chooses with the keyboard and closes without changing on Escape", async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host); const changed = vi.fn();
  try {
    await act(async () => root.render(<ChoiceMenu label="Filter field" value="" options={[{value:"name",label:"Employee name"},{value:"date",label:"Start date"}]} onChange={changed} searchable />));
    const button = host.querySelector('button')!;
    await act(async () => button.click());
    const input = document.querySelector('.choice-popover input')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,"start"); input.dispatchEvent(new Event("input",{bubbles:true})); });
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(1);
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true})));
    expect(changed).toHaveBeenCalledWith("date"); expect(document.querySelector('[role="listbox"]')).toBeNull();
    await act(async () => button.click());
    await act(async () => document.querySelector('.choice-popover input')!.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})));
    expect(changed).toHaveBeenCalledTimes(1); expect(document.querySelector('[role="listbox"]')).toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); }
});


it("renders outside a clipping panel and fits above the trigger near viewport edges", async () => {
  const host = document.createElement("div"); host.style.overflow = "hidden"; document.body.append(host);
  const root = createRoot(host);
  const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
    const menu = this.classList.contains("choice-popover");
    return { x: 950, y: 700, left: 950, right: 1050, top: 700, bottom: 738, width: 100, height: menu ? 180 : 38, toJSON: () => ({}) };
  });
  try {
    await act(async () => root.render(<ChoiceMenu label="Edge menu" value="" options={[{value:"a",label:"Alpha"}]} onChange={() => {}} />));
    await act(async () => host.querySelector('button')!.click());
    const menu = document.querySelector<HTMLElement>('.choice-popover')!;
    expect(menu.parentElement).toBe(document.body);
    expect(host.contains(menu)).toBe(false);
    expect(parseFloat(menu.style.left) + parseFloat(menu.style.width)).toBeLessThanOrEqual(window.innerWidth - 8);
    expect(parseFloat(menu.style.top) + 180).toBeLessThan(700);
    await act(async () => menu.dispatchEvent(new Event('pointerdown', {bubbles:true})));
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
    await act(async () => document.body.dispatchEvent(new Event('pointerdown', {bubbles:true})));
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  } finally { bounds.mockRestore(); await act(async () => root.unmount()); host.remove(); }
});
