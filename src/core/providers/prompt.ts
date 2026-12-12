import { languageName } from '../languages';
import type { TranslateRequest } from './types';

export function systemPrompt(req: TranslateRequest): string {
  return [
    `You are a translation engine inside a bilingual writing app.`,
    `Translate the text between <<< and >>> from ${languageName(req.from)} to ${languageName(req.to)}.`,
    `Output ONLY the translation: no quotation marks, no notes, no explanations, no <<< >>> markers.`,
    `Keep line breaks, Markdown, punctuation style, names, URLs and code unchanged.`,
    `Keep the author's register and tone. If earlier paragraphs are shown, stay consistent with their terminology.`,
  ].join(' ');
}

export function userPrompt(req: TranslateRequest): string {
  const from = languageName(req.from);
  const to = languageName(req.to);
  let out = '';
  if (req.context?.length) {
    out += 'Earlier paragraphs, for reference only (do not translate or repeat them):\n';
    for (const c of req.context) out += `[${from}] ${c.src}\n[${to}] ${c.tgt}\n\n`;
  }
  out += `<<<\n${req.text}\n>>>`;
  return out;
}

/** Strip things local models like to add: reasoning blocks, echoed markers, wrapping quotes. */
export function cleanModelOutput(s: string): string {
  let t = s.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  t = t.replace(/^<<<\s*\n?/, '').replace(/\n?\s*>>>$/, '').trim();
  if (t.length > 1 && /^["“„«].*["”»]$/s.test(t)) {
    // Only unwrap if the model wrapped the whole answer in one pair of quotes.
    const inner = t.slice(1, -1);
    if (!/["“”„«»]/.test(inner)) t = inner.trim();
  }
  return t;
}
