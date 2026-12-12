import { nonEmpty } from './doc';
import type { SimDoc } from './types';

/** One language as plain paragraphs (also valid Markdown). */
export function exportLanguage(doc: SimDoc, lang: string): string {
  return (
    doc.blocks
      .map((b) => b.variants[lang])
      .filter(nonEmpty)
      .map((v) => v.text.trim())
      .join('\n\n') + '\n'
  );
}

/** All languages interleaved, block by block, as Markdown. */
export function exportInterleaved(doc: SimDoc): string {
  const parts: string[] = [`# ${doc.title}`, ''];
  for (const b of doc.blocks) {
    const lines = doc.languages
      .filter((l) => nonEmpty(b.variants[l]))
      .map((l) => `**${l}** ${b.variants[l].text.trim().replace(/\n/g, '  \n')}`);
    if (lines.length) parts.push(lines.join('\n\n'), '', '---', '');
  }
  return parts.join('\n').replace(/\n---\n$/, '\n');
}

export function safeFileName(title: string): string {
  const cleaned = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim();
  return cleaned || 'Untitled';
}
