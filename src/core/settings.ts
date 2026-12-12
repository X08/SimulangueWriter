export type ProviderId = 'ollama' | 'openai' | 'deepl' | 'mock';

export interface Settings {
  provider: ProviderId;
  autoTranslate: boolean;
  /** Wait this long after the last keystroke before translating. */
  debounceMs: number;
  ollama: { baseUrl: string; model: string };
  openai: { baseUrl: string; model: string; apiKey: string };
  deepl: { apiKey: string; plan: 'free' | 'pro' };
}

export const DEFAULT_SETTINGS: Settings = {
  provider: 'ollama',
  autoTranslate: true,
  debounceMs: 1500,
  ollama: { baseUrl: 'http://localhost:11434', model: 'qwen2.5:7b' },
  openai: { baseUrl: 'http://localhost:8080/v1', model: 'local-model', apiKey: '' },
  deepl: { apiKey: '', plan: 'free' },
};

/** Merge stored settings over the defaults so new fields always exist. */
export function mergeSettings(stored: unknown): Settings {
  const s = (typeof stored === 'object' && stored ? stored : {}) as Partial<Settings>;
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    ollama: { ...DEFAULT_SETTINGS.ollama, ...(s.ollama ?? {}) },
    openai: { ...DEFAULT_SETTINGS.openai, ...(s.openai ?? {}) },
    deepl: { ...DEFAULT_SETTINGS.deepl, ...(s.deepl ?? {}) },
  };
}
