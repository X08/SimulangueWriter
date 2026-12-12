import type { Provider } from './types';

/** Fake translator for trying the app without any model: wraps text in the target tag. */
export function mockProvider(delayMs = 250): Provider {
  return {
    id: 'mock',
    async translate(req) {
      await new Promise((r) => setTimeout(r, delayMs));
      return { text: `[${req.to}] ${req.text}`, engine: 'demo' };
    },
  };
}
