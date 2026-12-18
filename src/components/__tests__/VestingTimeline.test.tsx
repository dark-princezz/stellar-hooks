import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { VestingTimeline } from "../VestingTimeline";

describe("<VestingTimeline />", () => {
  const props = { total: 1000n, start: 0, cliff: 100, end: 1000 };

  it("shows everything locked before the cliff", () => {
    render(<VestingTimeline {...props} now={50} />);
    expect(screen.getByText("Locked: 1000")).toBeTruthy();
    expect(screen.getByText("Claimed: 0")).toBeTruthy();
  });

  it("splits claimed, vested and locked after the cliff", () => {
    render(<VestingTimeline {...props} claimed={200n} now={500} />);
    expect(screen.getByText("Claimed: 200")).toBeTruthy();
    expect(screen.getByText("Vested (unclaimed): 300")).toBeTruthy();
    expect(screen.getByText("Locked: 500")).toBeTruthy();
  });

  it("is fully vested after the end", () => {
    render(<VestingTimeline {...props} now={2000} />);
    expect(screen.getByText("Locked: 0")).toBeTruthy();
  });
});
