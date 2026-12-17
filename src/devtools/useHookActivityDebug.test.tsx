import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { StellarProvider, useOptionalStellarHookDebugContext } from "../context";
import { useHookActivityDebug } from "./useHookActivityDebug";

describe("useHookActivityDebug", () => {
  it("records activity without re-rendering in a loop", async () => {
    let renders = 0;
    const { result, rerender } = renderHook(
      ({ status }) => {
        // Fail fast: an endless loop would otherwise hang the test run.
        if (++renders > 50) throw new Error("Render loop");
        useHookActivityDebug({ name: "useThing", status, error: null });
        return useOptionalStellarHookDebugContext();
      },
      { initialProps: { status: "loading" }, wrapper: StellarProvider },
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current?.entries).toMatchObject([{ name: "useThing", status: "loading" }]);

    rerender({ status: "success" });
    expect(result.current?.entries).toMatchObject([{ name: "useThing", status: "success" }]);
  });
});
