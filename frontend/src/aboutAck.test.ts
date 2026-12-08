import { afterEach, describe, expect, it } from "vitest";
import {
  ABOUT_GUIDE_VERSION,
  clearAboutAck,
  isWorkView,
  readAboutAck,
  writeAboutAck,
} from "./aboutAck";

afterEach(() => {
  clearAboutAck();
});

describe("isWorkView", () => {
  it("treats working modules as gated", () => {
    expect(isWorkView("matrix")).toBe(true);
    expect(isWorkView("compare")).toBe(true);
    expect(isWorkView("curve")).toBe(true);
    expect(isWorkView("dashboard")).toBe(true);
  });

  it("leaves home and about open", () => {
    expect(isWorkView("home")).toBe(false);
    expect(isWorkView("about")).toBe(false);
  });
});

describe("aboutAck storage", () => {
  it("starts unacknowledged", () => {
    expect(readAboutAck()).toBe(false);
  });

  it("persists acknowledgement for the current guide version", () => {
    writeAboutAck();
    expect(readAboutAck()).toBe(true);
    expect(readAboutAck(ABOUT_GUIDE_VERSION)).toBe(true);
  });

  it("invalidates acknowledgement when the guide version changes", () => {
    writeAboutAck("2026.1");
    expect(readAboutAck("2026.2")).toBe(false);
  });

  it("clears acknowledgement for an admin-style reset", () => {
    writeAboutAck();
    clearAboutAck();
    expect(readAboutAck()).toBe(false);
  });
});
