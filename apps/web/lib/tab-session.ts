"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

export function useTabSession(key: string) {
  const stored = useSyncExternalStore(
    () => () => {},
    () => sessionStorage.getItem(key),
    () => null,
  );
  const [override, setOverride] = useState<string | null | undefined>(
    undefined,
  );
  const raw = override === undefined ? stored : override;

  const save = useCallback(
    (value: string) => {
      sessionStorage.setItem(key, value);
      setOverride(value);
    },
    [key],
  );
  const clear = useCallback(() => {
    sessionStorage.removeItem(key);
    setOverride(null);
  }, [key]);

  return { raw, save, clear };
}
