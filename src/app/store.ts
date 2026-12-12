import { useEffect, useState } from 'preact/hooks';
import { newDoc } from '../core/doc';
import type { Settings } from '../core/settings';
import { DEFAULT_SETTINGS } from '../core/settings';
import type { SimDoc } from '../core/types';

export type DialogState =
  | null
  | { kind: 'confirm'; message: string; confirmLabel: string; resolve: (ok: boolean) => void }
  | { kind: 'settings' };

export interface AppState {
  doc: SimDoc;
  /** Absolute path in the desktop app; null for unsaved documents (and always in a plain browser). */
  path: string | null;
  dirty: boolean;
  settings: Settings;
  pending: number;
  busy: string[];
  errors: Record<string, string>;
  dialog: DialogState;
  toast: string | null;
}

export class Store<T> {
  private listeners = new Set<(s: T) => void>();
  constructor(private state: T) {}
  get = (): T => this.state;
  set = (fn: (s: T) => T): void => {
    const next = fn(this.state);
    if (next === this.state) return;
    this.state = next;
    for (const l of this.listeners) l(next);
  };
  subscribe = (l: (s: T) => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
}

export const store = new Store<AppState>({
  doc: newDoc(),
  path: null,
  dirty: false,
  settings: DEFAULT_SETTINGS,
  pending: 0,
  busy: [],
  errors: {},
  dialog: null,
  toast: null,
});

export function useStore<S>(selector: (s: AppState) => S): S {
  const [value, setValue] = useState(() => selector(store.get()));
  useEffect(() => {
    setValue(selector(store.get()));
    return store.subscribe((s) => {
      const next = selector(s);
      setValue((prev) => (Object.is(prev, next) ? prev : next));
    });
    // selectors here are module-level constants, so subscribing once is enough
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return value;
}
