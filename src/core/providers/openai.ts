import { httpPost } from '../http';
import type { Settings } from '../settings';
import { cleanModelOutput, systemPrompt, userPrompt } from './prompt';
import { ProviderError, type Provider } from './types';

/** Any OpenAI-compatible chat endpoint: llama.cpp server, LM Studio, vLLM, OpenAI, OpenRouter... */
export function openaiProvider(cfg: Settings['openai']): Provider {
  const base = cfg.baseUrl.replace(/\/+$/, '');
  return {
    id: 'openai',
    async translate(req) {
      let res;
      try {
        res = await httpPost(
          `${base}/chat/completions`,
          cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {},
          {
            model: cfg.model,
            temperature: 0.2,
            messages: [
              { role: 'system', content: systemPrompt(req) },
              { role: 'user', content: userPrompt(req) },
            ],
          },
          { signal: req.signal },
        );
      } catch (e) {
        throw new ProviderError(`Could not reach ${base}. (${String(e)})`);
      }
      if (res.status !== 200) throw new ProviderError(`Server answered ${res.status}: ${res.text.slice(0, 200)}`);
      const content = JSON.parse(res.text)?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new ProviderError('The server returned no text.');
      return { text: cleanModelOutput(content), engine: `openai:${cfg.model}` };
    },
  };
}
