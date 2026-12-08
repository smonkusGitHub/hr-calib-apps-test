import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PrototypeGate } from "./PrototypeGate";
import { setTokenProvider } from "./api";

vi.mock("./api", () => ({ setTokenProvider: vi.fn(), apiRequest: vi.fn(async () => new Response("{}")) }));
vi.mock("./SessionWorkspace", () => ({ SessionWorkspace: ({ name, onSignOut, onSwitch }: { name: string; onSignOut: () => void; onSwitch: (account: object) => void }) =>
  <div>Active: {name}<button onClick={() => onSwitch({ id: "demo-member-manager", name: "Blake Example", role: "manager", employee_id: "DEMO-MEM" })}>Change account</button><button onClick={onSignOut}>Sign out</button></div> }));

let container: HTMLDivElement;
let root: Root;
let requests: string[];
beforeEach(async () => {
  requests = [];
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    requests.push(path);
    if (path === "/api/prototype/profiles") return new Response(JSON.stringify([
      { id: "demo-finance-manager", name: "Avery Sample", role: "manager", employee_id: "DEMO-FIN", description: "Four Finance descendants." },
    ]));
    if (path === "/api/prototype/login") return new Response(JSON.stringify({ access_token: "prototype.synthetic" }));
    throw new Error(`Unexpected request: ${path}`);
  }));
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<PrototypeGate />));
});

it("removes the previous workspace while changing the test identity", async () => {
  await click("Avery Sample");
  expect(container.textContent).toContain("Active: Avery Sample");
  await click("Change account");
  expect(container.textContent).toContain("Active: Blake Example");
  expect(container.textContent).not.toContain("Active: Avery Sample");
  expect(requests.filter((path) => path === "/api/prototype/login")).toHaveLength(2);
  expect(vi.mocked(setTokenProvider).mock.calls).toContainEqual([null]);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

async function click(label: string) {
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label));
  expect(button).toBeTruthy();
  await act(async () => button!.click());
}

it("opens a selected test account and clears its token on sign out", async () => {
  expect(container.textContent).toContain("Test accounts");
  expect(container.textContent).toContain("do not verify identity through Microsoft or Okta");
  expect(requests).not.toContain("/api/prototype/login");
  await click("Avery Sample");
  expect(container.textContent).toContain("Active: Avery Sample");
  expect(container.textContent).not.toContain("prototype-banner");
  expect(setTokenProvider).toHaveBeenCalledWith(expect.any(Function));
  await click("Sign out");
  expect(setTokenProvider).toHaveBeenLastCalledWith(null);
  expect(container.textContent).not.toContain("Active: Avery Sample");
});
