import { newBlock } from './doc';
import type { Block, Origin, SimDoc, Variant } from './types';

export const FILE_EXTENSION = 'simul';

export class FormatError extends Error {}

const ORIGINS: Origin[] = ['authored', 'generated', 'edited', 'mixed'];

export function serialize(doc: SimDoc): string {
  return JSON.stringify(doc, null, 2) + '\n';
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Parse and validate a .simul file. Throws FormatError with a readable message. */
export function parse(text: string): SimDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new FormatError('This file is not valid JSON, so it is not a Simulangue document.');
  }
  if (!isObj(raw) || raw.format !== 'simulangue') throw new FormatError('This is not a Simulangue document.');
  if (typeof raw.version !== 'number' || raw.version > 1) {
    throw new FormatError(`This file uses format version ${String(raw.version)}, which this app is too old to read.`);
  }
  if (!Array.isArray(raw.languages) || raw.languages.length === 0 || !raw.languages.every((l) => typeof l === 'string' && l)) {
    throw new FormatError('The document has no valid language list.');
  }
  if (!Array.isArray(raw.blocks)) throw new FormatError('The document has no blocks.');

  const languages = [...new Set(raw.languages as string[])];
  const seen = new Set<string>();
  const blocks: Block[] = (raw.blocks as unknown[]).map((rb, i) => {
    if (!isObj(rb)) throw new FormatError(`Block ${i + 1} is malformed.`);
    let id = typeof rb.id === 'string' && rb.id ? rb.id : newBlock().id;
    while (seen.has(id)) id = newBlock().id;
    seen.add(id);
    const variants: Record<string, Variant> = {};
    let maxRev = 0;
    const rv = isObj(rb.variants) ? rb.variants : {};
    for (const [lang, v] of Object.entries(rv)) {
      if (!isObj(v) || typeof v.text !== 'string') throw new FormatError(`Block ${i + 1}, language "${lang}" is malformed.`);
      const origin = ORIGINS.includes(v.origin as Origin) ? (v.origin as Origin) : 'authored';
      const rev = typeof v.rev === 'number' && v.rev >= 0 ? v.rev : 1;
      const ack = typeof v.ack === 'number' && v.ack >= 0 ? v.ack : rev;
      variants[lang] = {
        text: v.text,
        origin,
        rev,
        ack,
        ...(typeof v.from === 'string' ? { from: v.from } : {}),
        ...(typeof v.engine === 'string' ? { engine: v.engine } : {}),
        ...(typeof v.at === 'string' ? { at: v.at } : {}),
        ...(typeof v.anchor === 'string' && typeof v.anchorRev === 'number' ? { anchor: v.anchor, anchorRev: v.anchorRev } : {}),
      };
      maxRev = Math.max(maxRev, rev, ack);
      // A language that appears in a block but not in the header is still kept.
      if (!languages.includes(lang)) languages.push(lang);
    }
    const seq = typeof rb.seq === 'number' ? Math.max(rb.seq, maxRev) : maxRev;
    return { id, seq, variants };
  });

  return {
    format: 'simulangue',
    version: 1,
    title: typeof raw.title === 'string' ? raw.title : 'Untitled',
    languages,
    blocks: blocks.length ? blocks : [newBlock()],
  };
}
