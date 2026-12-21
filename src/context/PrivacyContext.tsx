import React, { createContext, useContext, useMemo, useState, useCallback } from 'react';

export interface PrivacyContextValue {
  privacyMode: boolean;
  setPrivacyMode: (enabled: boolean) => void;
  togglePrivacyMode: () => void;
  maskBalance: (value: string | number, placeholder?: string) => string;
  maskAddress: (address: string, placeholder?: string) => string;
}

const DEFAULT_BALANCE_PLACEHOLDER = '••••••';
const DEFAULT_ADDRESS_PLACEHOLDER = 'G•••••••';

const PrivacyContext = createContext<PrivacyContextValue | null>(null);

export interface PrivacyProviderProps {
  children: React.ReactNode;
  defaultEnabled?: boolean;
  enabled?: boolean;
  onChange?: (enabled: boolean) => void;
}

export function PrivacyProvider({
  children,
  defaultEnabled = false,
  enabled,
  onChange,
}: PrivacyProviderProps) {
  const [internalEnabled, setInternalEnabled] = useState(defaultEnabled);
  const privacyMode = enabled !== undefined ? enabled : internalEnabled;

  const setPrivacyMode = useCallback(
    (next: boolean) => {
      if (enabled === undefined) {
        setInternalEnabled(next);
      }
      onChange?.(next);
    },
    [enabled, onChange],
  );

  const togglePrivacyMode = useCallback(() => {
    setPrivacyMode(!privacyMode);
  }, [privacyMode, setPrivacyMode]);

  const value = useMemo<PrivacyContextValue>(
    () => ({
      privacyMode,
      setPrivacyMode,
      togglePrivacyMode,
      maskBalance: (val, placeholder = DEFAULT_BALANCE_PLACEHOLDER) =>
        privacyMode ? placeholder : String(val),
      maskAddress: (addr, placeholder = DEFAULT_ADDRESS_PLACEHOLDER) =>
        privacyMode ? placeholder : addr,
    }),
    [privacyMode, setPrivacyMode, togglePrivacyMode],
  );

  return (
    <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>
  );
}

export function usePrivacy(): PrivacyContextValue {
  const ctx = useContext(PrivacyContext);
  if (!ctx) {
    // Graceful fallback when components are used outside a PrivacyProvider
    return {
      privacyMode: false,
      setPrivacyMode: () => {},
      togglePrivacyMode: () => {},
      maskBalance: (val) => String(val),
      maskAddress: (addr) => addr,
    };
  }
  return ctx;
}
