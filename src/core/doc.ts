import type { Block, Origin, SimDoc, Variant } from './types';

export const nonEmpty = (v?: Variant): v is Variant => !!v && v.text.trim() !== '';

export function newId(): string {
  const r = (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36))
    .replace(/-/g, '')
    .slice(0, 12);
  return 'b_' + r;
}

export function newBlock(): Block {
  return { id: newId(), seq: 0, variants: {} };
}

export function newDoc(languages: string[] = ['nl', 'en'], title = 'Untitled'): SimDoc {
  return { format: 'simulangue', version: 1, title, languages: [...languages], blocks: [newBlock()] };
}

// ---------- helpers ----------

function mapBlock(doc: SimDoc, id: string, fn: (b: Block) => Block): SimDoc {
  let changed = false;
  const blocks = doc.blocks.map((b) => {
    if (b.id !== id) return b;
    const nb = fn(b);
    if (nb !== b) changed = true;
    return nb;
  });
  return changed ? { ...doc, blocks } : doc;
}

export const findBlock = (doc: SimDoc, id: string) => doc.blocks.find((b) => b.id === id);
export const blockIndex = (doc: SimDoc, id: string) => doc.blocks.findIndex((b) => b.id === id);

function nextOrigin(prev: Variant | undefined, newText: string): Origin {
  if (!prev || prev.text.trim() === '' || newText.trim() === '') return 'authored';
  return prev.origin === 'generated' ? 'edited' : prev.origin;
}

// ---------- editing ----------

/**
 * Apply human edits to one or more languages of a block in a single clock tick.
 * All edited variants share the same rev, so they never look stale against each other
 * (used for e.g. merging blocks, where every language is merged the same way).
 */
export function editVariants(doc: SimDoc, blockId: string, texts: Record<string, string>): SimDoc {
  return mapBlock(doc, blockId, (b) => {
    const langs = Object.keys(texts).filter((l) => (b.variants[l]?.text ?? '') !== texts[l]);
    if (langs.length === 0) return b;
    const seq = b.seq + 1;
    const variants = { ...b.variants };
    const single = langs.length === 1;
    for (const l of langs) {
      const prev = b.variants[l];
      // Remember what this text looked like when the other languages matched it, so a later
      // pure append can be translated and appended instead of flagging a conflict.
      let anchor: { anchor: string; anchorRev: number } | undefined;
      if (single && texts[l].trim() !== '') {
        if (prev?.anchor !== undefined && prev.anchorRev !== undefined) {
          anchor = { anchor: prev.anchor, anchorRev: prev.anchorRev };
        } else if (nonEmpty(prev) && !staleness(b, l).stale && hasOthers(b, l)) {
          anchor = { anchor: prev.text, anchorRev: prev.rev };
        }
      }
      variants[l] = {
        ...(prev?.from ? { from: prev.from, engine: prev.engine, at: prev.at } : {}),
        text: texts[l],
        origin: nextOrigin(prev, texts[l]),
        rev: seq,
        ack: seq,
        ...(anchor ?? {}),
      };
    }
    return { ...b, seq, variants };
  });
}

function hasOthers(b: Block, lang: string): boolean {
  return Object.entries(b.variants).some(([l, w]) => l !== lang && nonEmpty(w));
}

/** Drop anchors that no longer have an out-of-date counterpart. */
function settle(b: Block): Block {
  let variants = b.variants;
  for (const [l, v] of Object.entries(b.variants)) {
    if (v.anchor === undefined) continue;
    const pending = Object.entries(b.variants).some(([k, w]) => k !== l && nonEmpty(w) && w.ack < v.rev);
    if (!pending) {
      const { anchor: _a, anchorRev: _r, ...rest } = v;
      if (variants === b.variants) variants = { ...variants };
      variants[l] = rest;
    }
  }
  return variants === b.variants ? b : { ...b, variants };
}

export function editVariant(doc: SimDoc, blockId: string, lang: string, text: string): SimDoc {
  return editVariants(doc, blockId, { [lang]: text });
}

export interface GeneratedInfo {
  from: string;
  srcRev: number;
  engine: string;
  at?: string;
}

/** Store machine output. Does not advance the clock: it inherits the source's rev. */
export function applyGenerated(doc: SimDoc, blockId: string, lang: string, text: string, info: GeneratedInfo): SimDoc {
  return mapBlock(doc, blockId, (b) =>
    settle({
      ...b,
      variants: {
        ...b.variants,
        [lang]: {
          text,
          origin: 'generated',
          rev: info.srcRev,
          ack: info.srcRev,
          from: info.from,
          engine: info.engine,
          at: info.at ?? new Date().toISOString(),
        },
      },
    }),
  );
}

export interface AppendPlan {
  /** The text newly added to `from` since the languages last matched. */
  added: string;
  /** What to put between the existing `to` text and the translated addition. */
  joiner: string;
}

/**
 * If `from` only gained text at its end since `to` last matched it, say what was added.
 * Returns null for anything else (rewrites, insertions in the middle, edits to `to` itself).
 */
export function pureAppend(b: Block, from: string, to: string): AppendPlan | null {
  const v = b.variants[from];
  const w = b.variants[to];
  if (!nonEmpty(v) || !nonEmpty(w)) return null;
  if (v.anchor === undefined || v.anchorRev === undefined) return null;
  if (w.ack < v.anchorRev || w.rev > v.anchorRev) return null; // target wasn't in step with the anchor, or has its own changes
  if (v.rev <= w.ack) return null; // nothing new
  if (!v.text.startsWith(v.anchor)) return null;
  const raw = v.text.slice(v.anchor.length);
  if (raw.trim() === '') return null;
  const lead = /^\s*/.exec(raw)![0];
  const joiner = lead.includes('\n') ? lead : /\s$/.test(w.text) ? '' : ' ';
  return { added: raw.trim(), joiner };
}

/** Append a translated addition to human text. The result is 'mixed' and counts as in step with the source. */
export function applyAppended(
  doc: SimDoc,
  blockId: string,
  lang: string,
  translated: string,
  info: { from: string; srcRev: number; engine: string; joiner: string; at?: string },
): SimDoc {
  return mapBlock(doc, blockId, (b) => {
    const w = b.variants[lang];
    if (!nonEmpty(w)) return b;
    return settle({
      ...b,
      variants: {
        ...b.variants,
        [lang]: {
          text: w.text + info.joiner + translated,
          origin: 'mixed',
          rev: info.srcRev,
          ack: info.srcRev,
          from: info.from,
          engine: info.engine,
          at: info.at ?? new Date().toISOString(),
        },
      },
    });
  });
}

/** The user looked at the other languages and says this variant is still right. */
export function keepVariant(doc: SimDoc, blockId: string, lang: string): SimDoc {
  return mapBlock(doc, blockId, (b) => {
    const v = b.variants[lang];
    if (!v) return b;
    const newest = maxRev(b, lang);
    if (v.ack >= newest) return b;
    return settle({ ...b, variants: { ...b.variants, [lang]: { ...v, ack: newest } } });
  });
}

function maxRev(b: Block, exceptLang?: string): number {
  let m = 0;
  for (const [l, v] of Object.entries(b.variants)) {
    if (l !== exceptLang && nonEmpty(v)) m = Math.max(m, v.rev);
  }
  return m;
}

// ---------- staleness ----------

export interface Staleness {
  stale: boolean;
  /** Language holding the newest content this variant hasn't caught up with. */
  against?: string;
}

export function staleness(b: Block, lang: string): Staleness {
  const v = b.variants[lang];
  if (!nonEmpty(v)) return { stale: false };
  let against: string | undefined;
  let best = v.ack;
  for (const [l, w] of Object.entries(b.variants)) {
    if (l !== lang && nonEmpty(w) && w.rev > best) {
      best = w.rev;
      against = l;
    }
  }
  return against ? { stale: true, against } : { stale: false };
}

/** The variant that carries the newest human content (ties: first in column order). */
export function newestLanguage(b: Block, languages: string[]): string | undefined {
  let best: string | undefined;
  let rev = -1;
  for (const l of languages) {
    const v = b.variants[l];
    if (nonEmpty(v) && v.rev > rev) {
      rev = v.rev;
      best = l;
    }
  }
  return best;
}

// ---------- structure ----------

export function insertBlockAfter(doc: SimDoc, afterId: string | null): { doc: SimDoc; id: string } {
  const nb = newBlock();
  const i = afterId == null ? -1 : blockIndex(doc, afterId);
  const blocks = [...doc.blocks];
  blocks.splice(i + 1, 0, nb);
  return { doc: { ...doc, blocks }, id: nb.id };
}

export function deleteBlock(doc: SimDoc, id: string): SimDoc {
  if (doc.blocks.length <= 1) {
    // Keep at least one (empty) block so there is always somewhere to type.
    return { ...doc, blocks: [newBlock()] };
  }
  return { ...doc, blocks: doc.blocks.filter((b) => b.id !== id) };
}

/** Split the text of `lang` at `caret`; the tail goes to a new block below. */
export function splitBlock(doc: SimDoc, blockId: string, lang: string, caret: number): { doc: SimDoc; id: string } {
  const b = findBlock(doc, blockId);
  const text = b?.variants[lang]?.text ?? '';
  const head = text.slice(0, caret).replace(/\s+$/, '');
  const tail = text.slice(caret).replace(/^\s+/, '');
  let d = editVariant(doc, blockId, lang, head);
  const ins = insertBlockAfter(d, blockId);
  d = ins.doc;
  if (tail) d = editVariant(d, ins.id, lang, tail);
  return { doc: d, id: ins.id };
}

/** Merge a block into the one above it, language by language. */
export function mergeUp(doc: SimDoc, blockId: string): { doc: SimDoc; id: string } | null {
  const i = blockIndex(doc, blockId);
  if (i <= 0) return null;
  const prev = doc.blocks[i - 1];
  const cur = doc.blocks[i];
  const texts: Record<string, string> = {};
  for (const l of doc.languages) {
    const a = prev.variants[l]?.text ?? '';
    const c = cur.variants[l]?.text ?? '';
    const joined = [a, c].filter((t) => t.trim() !== '').join(' ');
    if (joined !== a) texts[l] = joined;
  }
  let d = editVariants(doc, prev.id, texts);
  d = { ...d, blocks: d.blocks.filter((b) => b.id !== blockId) };
  return { doc: d, id: prev.id };
}

/**
 * Pasted text with blank lines becomes several blocks. The first paragraph replaces
 * the selection inside the current cell; the rest become new blocks below.
 * Returns the ids of every block touched, last one last.
 */
export function pasteParagraphs(
  doc: SimDoc,
  blockId: string,
  lang: string,
  selStart: number,
  selEnd: number,
  pasted: string,
): { doc: SimDoc; lastId: string; caret: number; touched: string[] } {
  const paras = pasted.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const cur = findBlock(doc, blockId)?.variants[lang]?.text ?? '';
  const before = cur.slice(0, selStart);
  const after = cur.slice(selEnd);
  if (paras.length <= 1) {
    const insert = paras[0] ?? '';
    const text = before + insert + after;
    return { doc: editVariant(doc, blockId, lang, text), lastId: blockId, caret: (before + insert).length, touched: [blockId] };
  }
  let d = editVariant(doc, blockId, lang, before + paras[0]);
  let last = blockId;
  const touched = [blockId];
  for (let i = 1; i < paras.length; i++) {
    const isLast = i === paras.length - 1;
    const ins = insertBlockAfter(d, last);
    d = editVariant(ins.doc, ins.id, lang, isLast ? paras[i] + after : paras[i]);
    last = ins.id;
    touched.push(last);
  }
  return { doc: d, lastId: last, caret: paras[paras.length - 1].length, touched };
}

// ---------- languages ----------

export function addLanguage(doc: SimDoc, tag: string): SimDoc {
  const t = tag.trim();
  if (!t || doc.languages.some((l) => l.toLowerCase() === t.toLowerCase())) return doc;
  return { ...doc, languages: [...doc.languages, t] };
}

export function removeLanguage(doc: SimDoc, tag: string): SimDoc {
  if (doc.languages.length <= 1) return doc;
  return {
    ...doc,
    languages: doc.languages.filter((l) => l !== tag),
    blocks: doc.blocks.map((b) => {
      if (!(tag in b.variants)) return b;
      const { [tag]: _gone, ...rest } = b.variants;
      return { ...b, variants: rest };
    }),
  };
}

export function moveLanguage(doc: SimDoc, tag: string, dir: -1 | 1): SimDoc {
  const i = doc.languages.indexOf(tag);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= doc.languages.length) return doc;
  const languages = [...doc.languages];
  [languages[i], languages[j]] = [languages[j], languages[i]];
  return { ...doc, languages };
}

export function setTitle(doc: SimDoc, title: string): SimDoc {
  return doc.title === title ? doc : { ...doc, title };
}
