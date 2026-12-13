import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { readText, writeText } from '@/platform/files';

import { buy, readPrice, restore, startStore, storeAvailable, type BuyResult, type RestoreResult } from './appstore';

// Whether this phone has Pro. Kept in its own small file, apart from the
// inventory, so a backup never carries a purchase and a restore never loses one.

const FILE = 'pro.json';

/**
 * Developer tools (pretend Pro, sample homes) show in dev builds, on the web
 * preview and in a "playtest" build for TestFlight, which the iPhone build
 * makes by setting EXPO_PUBLIC_PLAYTEST=1. They are never in a store build.
 */
export const DEV_TOOLS = __DEV__ || Platform.OS === 'web' || process.env.EXPO_PUBLIC_PLAYTEST === '1';

export interface ProState {
  ready: boolean;
  /** Pro is on, for whichever reason. */
  isPro: boolean;
  /** Bought through the App Store (as last confirmed). */
  owned: boolean;
  /** Developer setting: behave as if Pro were bought. */
  pretend: boolean;
  /** Developer setting: behave as the free version even when Pro is bought, to see its limits and paywall. */
  pretendFree: boolean;
  /** The store is switched on and can sell or restore. */
  storeOpen: boolean;
  /** The store's own price text, when it could be read. */
  price: string | null;
  busy: boolean;
}

let state: ProState = { ready: false, isPro: false, owned: false, pretend: false, pretendFree: false, storeOpen: false, price: null, busy: false };
const listeners = new Set<() => void>();
let started: Promise<void> | null = null;

function set(patch: Partial<ProState>) {
  const next = { ...state, ...patch };
  // "Act as the free version" wins over both a real purchase and "Pretend Pro", so a tester who owns Pro can see the free app.
  next.isPro = DEV_TOOLS && next.pretendFree ? false : next.owned || (DEV_TOOLS && next.pretend);
  state = next;
  for (const l of listeners) l();
}

function persist() {
  void writeText(FILE, JSON.stringify({ owned: state.owned, pretend: state.pretend, pretendFree: state.pretendFree })).catch(() => {});
}

function setOwned(owned: boolean) {
  if (owned === state.owned) return;
  set({ owned });
  persist();
}

export const pro = {
  start(): Promise<void> {
    if (!started) {
      started = (async () => {
        try {
          const saved = JSON.parse((await readText(FILE)) ?? '{}') as { owned?: unknown; pretend?: unknown; pretendFree?: unknown };
          // The saved answer lets Pro work offline; the store corrects it below when it can be reached.
          set({ owned: saved.owned === true && storeAvailable(), pretend: saved.pretend === true, pretendFree: saved.pretendFree === true });
        } catch {
          // No saved answer yet.
        }
        set({ ready: true, storeOpen: storeAvailable() });
        try {
          const result = await startStore(setOwned);
          if (storeAvailable()) {
            // null means the iPhone could not say: keep the saved answer.
            if (result.owned !== null) setOwned(result.owned);
            set({ price: result.price });
          }
        } catch {
          // Offline or the store is unreachable: keep the saved answer.
        }
      })();
    }
    return started;
  },

  async buy(): Promise<BuyResult> {
    if (!state.storeOpen || state.busy) return 'failed';
    set({ busy: true });
    const result = await buy();
    if (result === 'purchased') setOwned(true);
    set({ busy: false });
    return result;
  },

  async restore(): Promise<RestoreResult> {
    if (!state.storeOpen || state.busy) return 'failed';
    set({ busy: true });
    const result = await restore();
    if (result === 'restored') setOwned(true);
    set({ busy: false });
    return result;
  },

  /** Reads the price again when it wasn't there at the start (the phone was offline). */
  async refreshPrice(): Promise<void> {
    if (!state.storeOpen || state.price !== null) return;
    const price = await readPrice();
    if (price !== null) set({ price });
  },

  setPretend(pretend: boolean): void {
    if (!DEV_TOOLS) return;
    set(pretend ? { pretend, pretendFree: false } : { pretend });
    persist();
  },

  /** Developer setting: act as the free version, whatever has been bought. The purchase itself is kept. */
  setPretendFree(pretendFree: boolean): void {
    if (!DEV_TOOLS) return;
    set(pretendFree ? { pretendFree, pretend: false } : { pretendFree });
    persist();
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  snapshot(): ProState {
    return state;
  },
};

export function usePro(): ProState {
  return useSyncExternalStore(pro.subscribe, pro.snapshot, pro.snapshot);
}
