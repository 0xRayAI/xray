import { describe, expect, it } from "vitest";
import { conferAskPath } from "../../nucleus/confer-host.js";

describe("conferAskPath", () => {
  it("keeps a plain todo id inside the state directory", () => {
    expect(conferAskPath("card-1", "/repo")).toBe("/repo/.xray/state/confer-ask-card-1.json");
  });

  it("rejects a todo id that leaves the state directory", () => {
    expect(() => conferAskPath("../passwd", "/repo")).toThrow(/single path segment/);
    expect(() => conferAskPath("a/b", "/repo")).toThrow(/single path segment/);
  });
});
