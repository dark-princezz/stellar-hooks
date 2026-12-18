import { useEffect, useRef } from "react";
import { useOptionalStellarHookDebugContext } from "../context";

export interface HookActivityDebugOptions {
  name: string;
  status: string;
  error: unknown;
}

function isDevEnvironment(): boolean {
  return typeof process === "undefined" || process.env.NODE_ENV !== "production";
}

function normalizeError(error: unknown): string | null {
  if (!error) {
    return null;
  }

  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "object" && error !== null && "message" in error) {
    const maybeMessage = (error as { message?: unknown }).message;
    return typeof maybeMessage === "string" ? maybeMessage : String(error);
  }

  return String(error);
}

export function useHookActivityDebug({
  name,
  status,
  error,
}: HookActivityDebugOptions): void {
  // Depend on these stable callbacks, not the whole context: its value changes with
  // every update, so depending on it would make each update trigger another.
  const { register, update, unregister } = useOptionalStellarHookDebugContext() ?? {};
  const idRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isDevEnvironment() || !register || !update) {
      return;
    }

    const entry = {
      name,
      status,
      lastError: normalizeError(error),
    };

    if (!idRef.current) {
      idRef.current = register(entry);
      return;
    }

    update(idRef.current, entry);
  }, [register, update, error, name, status]);

  useEffect(
    () => () => {
      if (!unregister || !idRef.current) {
        return;
      }

      unregister(idRef.current);
      idRef.current = null;
    },
    [unregister],
  );
}
