/**
 * @file useVestingClaim.ts
 * @description Claim the currently vested amount from a vesting contract and refresh the schedule.
 * @package stellar-hooks
 * @license MIT
 */

import type { StellarContractId } from "../types";
import { useCallback } from "react";
import { Address } from "@stellar/stellar-sdk";
import { useSorobanContract } from "./useSorobanContract";
import { useVestingSchedule, type UseVestingScheduleOptions } from "./useVestingSchedule";
import type { VestingSchedule } from "../utils/vesting";
import type { TransactionStatus } from "../types";

export interface UseVestingClaimOptions extends UseVestingScheduleOptions {
  /** Contract method that claims vested tokens. Default: `"claim"`. */
  claimMethod?: string;
}

export interface UseVestingClaimReturn {
  /** Sign and submit `claim(beneficiary)`; resolves once the schedule has been re-read, after which `schedule` is updated. */
  claim: () => Promise<void>;
  /** Schedule as of the latest read (updated after a successful claim). */
  schedule: VestingSchedule | null;
  /** Amount currently claimable (0n when nothing has vested or no schedule is loaded). */
  claimable: bigint;
  status: TransactionStatus;
  isClaiming: boolean;
  isLoading: boolean;
  error: Error | null;
  reset: () => void;
}

/**
 * Claim whatever has vested for `beneficiary` and report the updated schedule afterward.
 * Expects the contract to expose `claim(beneficiary)` and `get_schedule(beneficiary)`.
 *
 * @example
 * ```tsx
 * const { claim, claimable, isClaiming } = useVestingClaim(contractId, publicKey);
 * <button disabled={claimable === 0n || isClaiming} onClick={() => void claim()}>Claim</button>
 * ```
 */
export function useVestingClaim(
  contractId: string,
  beneficiary: string | null | undefined,
  options: UseVestingClaimOptions = {},
): UseVestingClaimReturn {
  const { claimMethod = "claim", ...scheduleOptions } = options;
  const { schedule, isLoading, error: readError, refetch } = useVestingSchedule(
    contractId,
    beneficiary,
    scheduleOptions,
  );
  const contract = useSorobanContract(contractId as StellarContractId);

  const claim = useCallback(async () => {
    if (!beneficiary) throw new Error("A beneficiary address is required to claim.");
    await contract.write(claimMethod, [new Address(beneficiary).toScVal()]);
    await refetch();
  }, [beneficiary, claimMethod, contract, refetch]);

  const claimable = schedule?.claimable ?? 0n;
  const status = contract.status;

  return {
    claim,
    schedule,
    claimable,
    status,
    isClaiming: status === "submitting" || status === "polling",
    isLoading,
    error: (contract.error as Error | null) ?? readError,
    reset: contract.reset,
  };
}
