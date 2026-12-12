import { httpPost } from '../http';
import type { Settings } from '../settings';
import { cleanModelOutput, systemPrompt, userPrompt } from './prompt';
import { ProviderError, type Provider } from './types';

export function ollamaProvider(cfg: Settings['ollama']): Provider {
  const base = cfg.baseUrl.replace(/\/+$/, '');
  return {
    id: 'ollama',
    async translate(req) {
      let res;
      try {
        res = await httpPost(
          `${base}/api/chat`,
          {},
          {
            model: cfg.model,
            stream: false,
            options: { temperature: 0.2 },
            messages: [
              { role: 'system', content: systemPrompt(req) },
              { role: 'user', content: userPrompt(req) },
            ],
          },
          { signal: req.signal },
        );
      } catch (e) {
        throw new ProviderError(`Could not reach Ollama at ${base}. Is it running? (${String(e)})`);
      }
      if (res.status !== 200) throw new ProviderError(`Ollama answered ${res.status}: ${res.text.slice(0, 200)}`);
      const content = JSON.parse(res.text)?.message?.content;
      if (typeof content !== 'string') throw new ProviderError('Ollama returned no text.');
      return { text: cleanModelOutput(content), engine: `ollama:${cfg.model}` };
    },
  };
}
