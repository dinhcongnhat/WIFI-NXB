'use client';

import { createContext, useContext, useEffect } from 'react';

export const UploadActivity = createContext<((delta: number) => void) | null>(null);

export function useUploadActivity(active: boolean) {
  const update = useContext(UploadActivity);
  useEffect(() => {
    if (!active || !update) return;
    update(1);
    return () => update(-1);
  }, [active, update]);
}
