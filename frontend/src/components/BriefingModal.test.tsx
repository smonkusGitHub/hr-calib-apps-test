import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { BriefingModal } from "./BriefingModal";
import { Ctx, type AppCtx } from "../context";
import { downloadPdf } from "../briefingReport";
import { employee, withEvidence } from "../testing/employee";
import type { Employee } from "../types";

let finish: (rows: Employee[]) => void;
let requested: { session: string; cycle: string };
vi.mock("../api", () => ({ fetchEmployees: (session: string, cycle: string) => {
  requested = { session, cycle }; return new Promise<Employee[]>((resolve) => { finish = resolve; });
} }));
vi.mock("../briefingReport", async (original) => ({ ...await original<typeof import("../briefingReport")>(), downloadPdf: vi.fn(() => ({ ok: true })) }));

it("waits for scoped full evidence before export and never adds people outside the displayed scope", async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div"); document.body.append(container); const root = createRoot(container);
  try {
    const context = { reportOpen: true, employees: [employee("A")], sessionId: "session", cycleId: "2026", setReportOpen: vi.fn(), setReportSeed: vi.fn() } as unknown as AppCtx;
    await act(async () => root.render(<Ctx.Provider value={context}><BriefingModal /></Ctx.Provider>));
    const pdf = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Download PDF")!;
    expect(pdf.disabled).toBe(true); expect(requested).toEqual({ session: "session", cycle: "2026" });
    expect(container.textContent).toContain("Loading report evidence");
    await act(async () => finish([withEvidence("A"), withEvidence("HIDDEN")]));
    expect(container.textContent).not.toContain("Complete evidence for A");
    await act(async()=>pdf.click());
    expect(vi.mocked(downloadPdf).mock.calls.at(-1)![0]?.includeOverview).toBe(false);
    const performance=[...container.querySelectorAll('label')].find(label=>label.textContent==='Performance goals')!.querySelector<HTMLInputElement>('input')!;
    await act(async()=>performance.click());
    expect(container.textContent).toContain("Complete evidence for A");
    expect(container.textContent).not.toContain("HIDDEN"); expect(pdf.disabled).toBe(false);
    await act(async () => pdf.click());
    const rows = vi.mocked(downloadPdf).mock.calls.at(-1)![1];
    expect(rows).toHaveLength(1); expect(rows[0].overview).toContain("Complete evidence for A");
  } finally { await act(async () => root.unmount()); container.remove(); }
});
