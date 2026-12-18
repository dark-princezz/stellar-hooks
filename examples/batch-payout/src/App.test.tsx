/**
 * @file App.test.tsx
 * @description Component tests for the batch payout example (#1334): CSV
 *   parsing/validation UI, chunked submission through the transaction hook,
 *   and per-recipient pending → submitted → confirmed/failed status table.
 * @package stellar-hooks-batch-payout
 * @license MIT
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrKey } from "@stellar/stellar-sdk";
import App from "./App";

// ─── Mocks ────────────────────────────────────────────────────────────────────

const VALID_A = StrKey.encodeEd25519PublicKey(
  Uint8Array.from({ length: 32 }, (_, i) => i + 1),
);
const VALID_B = StrKey.encodeEd25519PublicKey(
  Uint8Array.from({ length: 32 }, (_, i) => 32 - i),
);

type MultiOpOptions = {
  onSuccess?: (hash: string) => void;
  onError?: (error: unknown) => void;
};

let hookOptions: MultiOpOptions | null = null;
let submitCalls = 0;
const submitMock = vi.fn();

vi.mock("stellar-hooks", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    StellarProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    useFreighter: () => ({
      isInstalled: true,
      isConnected: true,
      publicKey: "GMOCKED",
      connect: vi.fn(),
      disconnect: vi.fn(),
    }),
    useMultiOperationTransaction: (options: MultiOpOptions) => {
      hookOptions = options;
      return {
        build: vi.fn(),
        submit: submitMock,
        reset: vi.fn(),
        status: "idle",
        hash: null,
        error: null,
        isLoading: false,
        isSuccess: false,
        isError: false,
      };
    },
  };
});

const batchInput = [
  "address,amount,memo",
  `${VALID_A},10.5,june payout`,
  "NOTASTELLARADDRESS,7",
  `${VALID_B},3`,
].join("\n");

function typeBatchInput(text: string) {
  fireEvent.change(screen.getByTestId("payout-input"), {
    target: { value: text },
  });
}

async function clickSubmit() {
  fireEvent.click(screen.getByTestId("submit-batch"));
  await waitFor(() => expect(submitMock).toHaveBeenCalled());
}

describe("batch payout example", () => {
  beforeEach(() => {
    submitMock.mockReset();
    submitCalls = 0;
    hookOptions = null;
    submitMock.mockImplementation(async () => {
      submitCalls += 1;
      hookOptions?.onSuccess?.(`hash-${submitCalls}`);
    });
    render(<App />);
  });

  it("parses pasted CSV input, validating recipients and surfacing per-line issues", () => {
    typeBatchInput(batchInput);

    expect(screen.getByTestId("row-2")).toBeTruthy();
    expect(screen.getByTestId("row-4")).toBeTruthy();
    expect(screen.queryByTestId("row-3")).toBeNull();

    expect(screen.getByTestId("issue-3").textContent).toContain("Invalid Stellar recipient address");
    expect(screen.getByTestId("payout-summary").textContent).toContain("Valid recipients: 2");
    expect(screen.getByTestId("payout-summary").textContent).toContain("Issues: 1");
    expect(screen.getByTestId("payout-summary").textContent).toContain("Total: 13.5000000 XLM");
  });

  it("starts every recipient row in the pending state", () => {
    typeBatchInput(`${VALID_A},1\n${VALID_B},2`);
    expect(screen.getByTestId("status-1").textContent).toBe("pending");
    expect(screen.getByTestId("status-2").textContent).toBe("pending");
  });

  it("submits one chunked transaction and marks every recipient confirmed with the tx hash", async () => {
    typeBatchInput(`${VALID_A},1\n${VALID_B},2`);

    await clickSubmit();

    expect(submitMock).toHaveBeenCalledTimes(1);
    const operations = submitMock.mock.calls[0]?.[0] as unknown[];
    expect(operations).toHaveLength(2);

    await waitFor(() => {
      expect(screen.getByTestId("status-1").textContent).toBe("confirmed");
      expect(screen.getByTestId("status-2").textContent).toBe("confirmed");
    });
    expect(screen.getByTestId("tx-1").textContent).toBe("hash-1");
    expect(screen.getByTestId("tx-2").textContent).toBe("hash-1");
    expect(screen.getByTestId("payout-result").textContent).toContain("2 payout(s)");
  });

  it("chunks submissions when the operations-per-transaction limit is lowered", async () => {
    typeBatchInput(`${VALID_A},1\n${VALID_B},2`);
    fireEvent.change(screen.getByTestId("chunk-size"), { target: { value: "1" } });

    await clickSubmit();
    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(2));

    expect(submitMock.mock.calls[0]?.[0]).toHaveLength(1);
    expect(submitMock.mock.calls[1]?.[0]).toHaveLength(1);

    await waitFor(() => {
      expect(screen.getByTestId("status-1").textContent).toBe("confirmed");
      expect(screen.getByTestId("status-2").textContent).toBe("confirmed");
    });
    expect(screen.getByTestId("tx-1").textContent).toBe("hash-1");
    expect(screen.getByTestId("tx-2").textContent).toBe("hash-2");
  });

  it("marks the chunk's recipients failed with the error message when submission rejects", async () => {
    submitMock.mockImplementation(async () => {
      submitCalls += 1;
      hookOptions?.onError?.({ type: "network", message: "horizon unreachable" });
      throw new Error("horizon unreachable");
    });

    typeBatchInput(`${VALID_A},1\n${VALID_B},2`);

    await clickSubmit();

    await waitFor(() => {
      expect(screen.getByTestId("status-1").textContent).toBe("failed");
      expect(screen.getByTestId("status-2").textContent).toBe("failed");
    });
    expect(screen.getByTestId("tx-1").textContent).toContain("horizon unreachable");
    expect(screen.getByTestId("payout-result").textContent).toContain("Batch payout stopped");
  });
});
