import type { Settings } from '../settings';
import { deeplProvider } from './deepl';
import { mockProvider } from './mock';
import { ollamaProvider } from './ollama';
import { openaiProvider } from './openai';
import type { Provider } from './types';

export function makeProvider(s: Settings): Provider {
  switch (s.provider) {
    case 'ollama':
      return ollamaProvider(s.ollama);
    case 'openai':
      return openaiProvider(s.openai);
    case 'deepl':
      return deeplProvider(s.deepl);
    case 'mock':
      return mockProvider();
  }
}

export type { Provider, TranslateRequest, TranslateResult } from './types';
export { ProviderError } from './types';
