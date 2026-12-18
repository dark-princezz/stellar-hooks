/**
 * @file useVestingSchedule.ts
 * @description Read a cliff + linear vesting schedule from a vesting contract.
 * @package stellar-hooks
 * @license MIT
 */

import { useMemo } from "react";
import { Address } from "@stellar/stellar-sdk";
import { useSorobanRead } from "./useSorobanRead";
import {
  describeVesting,
  parseVestingSchedule,
  type VestingSchedule,
} from "../utils/vesting";

export interface UseVestingScheduleOptions {
  /** Contract method returning the schedule. Default: `"get_schedule"`. */
  method?: string;
  /** Enable fetching. Default: true. */
  enabled?: boolean;
  /** Poll interval in ms (0 disables). Default: 0. */
  refetchInterval?: number;
  /** Unix seconds to evaluate the schedule at. Default: now, at each fetch/render. */
  now?: number;
}

export interface UseVestingScheduleReturn {
  /** Total, vested, claimed, claimable, remaining and locked amounts plus cliff/end times. */
  schedule: VestingSchedule | null;
  isLoading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
}

/**
 * Read a beneficiary's vesting schedule from a contract exposing
 * `get_schedule(beneficiary) -> { total, claimed, start, cliff, end }`
 * (amounts in stroops / base units, times in unix seconds).
 *
 * @example
 * ```tsx
 * const { schedule } = useVestingSchedule(contractId, publicKey);
 * schedule?.claimable; // bigint
 * ```
 */
export function useVestingSchedule(
  contractId: string | null | undefined,
  beneficiary: string | null | undefined,
  options: UseVestingScheduleOptions = {},
): UseVestingScheduleReturn {
  const { method = "get_schedule", enabled = true, refetchInterval = 0, now } = options;

  const read = useSorobanRead<unknown>(
    contractId,
    method,
    beneficiary ? [new Address(beneficiary).toScVal()] : [],
    { enabled: enabled && !!beneficiary, refetchInterval },
  );

  const schedule = useMemo(() => {
    if (read.data == null) return null;
    return describeVesting(parseVestingSchedule(read.data), now ?? Math.floor(Date.now() / 1000));
  }, [read.data, now]);

  return {
    schedule,
    isLoading: read.isLoading,
    error: read.error,
    refetch: read.refetch,
  };
}
