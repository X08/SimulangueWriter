import { httpPost } from '../http';
import type { Settings } from '../settings';
import { ProviderError, type Provider } from './types';

/** DeepL wants upper-case codes, and region-specific targets for some languages. */
export function deeplSource(tag: string): string {
  return tag.split('-')[0].toUpperCase();
}

export function deeplTarget(tag: string): string {
  const [lang, region] = tag.split('-');
  const l = lang.toUpperCase();
  if (l === 'EN') return region && /^(GB|US)$/i.test(region) ? `EN-${region.toUpperCase()}` : 'EN-GB';
  if (l === 'PT') return region && /^(BR|PT)$/i.test(region) ? `PT-${region.toUpperCase()}` : 'PT-PT';
  if (l === 'ZH') return 'ZH';
  return l;
}

export function deeplProvider(cfg: Settings['deepl']): Provider {
  const base = cfg.plan === 'pro' ? 'https://api.deepl.com' : 'https://api-free.deepl.com';
  return {
    id: 'deepl',
    async translate(req) {
      if (!cfg.apiKey) throw new ProviderError('Add your DeepL API key in Settings.');
      const body: Record<string, unknown> = {
        text: [req.text],
        source_lang: deeplSource(req.from),
        target_lang: deeplTarget(req.to),
        preserve_formatting: true,
      };
      if (req.context?.length) body.context = req.context.map((c) => c.src).join('\n');
      let res;
      try {
        res = await httpPost(`${base}/v2/translate`, { Authorization: `DeepL-Auth-Key ${cfg.apiKey}` }, body, {
          signal: req.signal,
        });
      } catch (e) {
        throw new ProviderError(`Could not reach DeepL. (${String(e)})`);
      }
      if (res.status !== 200) throw new ProviderError(`DeepL answered ${res.status}: ${res.text.slice(0, 200)}`);
      const text = JSON.parse(res.text)?.translations?.[0]?.text;
      if (typeof text !== 'string') throw new ProviderError('DeepL returned no text.');
      return { text, engine: 'deepl' };
    },
  };
}
