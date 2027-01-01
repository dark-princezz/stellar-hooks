import { existsSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { getSandboxUrls, HOOK_SANDBOXES } from "../utils/sandboxes";

describe("Sandbox Templates Utility", () => {
  it("only lists sandboxes whose example file exists", () => {
    const entries = Object.values(HOOK_SANDBOXES);
    expect(entries.length).toBeGreaterThan(0);
    for (const { examplePath } of entries) {
      expect(existsSync(examplePath), examplePath).toBe(true);
    }
  });

  it("returns StackBlitz and CodeSandbox URLs via getSandboxUrls", () => {
    const urls = getSandboxUrls("tryOnline");
    expect(urls?.stackblitzUrl).toContain("stackblitz.com");
    expect(urls?.codesandboxUrl).toContain("codesandbox.io");
  });

  it("returns null for unknown hook name", () => {
    expect(getSandboxUrls("useNonExistentHook")).toBeNull();
  });
});
