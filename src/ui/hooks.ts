import { useSyncExternalStore, useEffect, useState } from 'react';
import { appStore } from './appStore';

/** Re-render on any store change; components read what they need from the store. */
export const useAppStore = () => {
  useSyncExternalStore(appStore.subscribe, appStore.getVersion);
  return appStore;
};

export const useMediaQuery = (q: string): boolean => {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
};

import { settingsStore } from './settingsStore';
export const useSettings = () => {
  useSyncExternalStore(settingsStore.subscribe, settingsStore.getVersion);
  return settingsStore;
};
