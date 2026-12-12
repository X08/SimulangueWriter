import { describe, expect, it } from 'vitest';
import {
  applyGenerated, editVariant, editVariants, keepVariant, mergeUp, newDoc, newestLanguage,
  pasteParagraphs, removeLanguage, splitBlock, staleness,
} from '../src/core/doc';

const id0 = (d: ReturnType<typeof newDoc>) => d.blocks[0].id;

describe('origin tracking', () => {
  it('first text is authored; editing generated text makes it edited', () => {
    let d = newDoc();
    d = editVariant(d, id0(d), 'nl', 'Hallo wereld');
    expect(d.blocks[0].variants.nl.origin).toBe('authored');
    d = applyGenerated(d, id0(d), 'en', 'Hello world', { from: 'nl', srcRev: d.blocks[0].variants.nl.rev, engine: 't' });
    expect(d.blocks[0].variants.en.origin).toBe('generated');
    d = editVariant(d, id0(d), 'en', 'Hello, world');
    expect(d.blocks[0].variants.en.origin).toBe('edited');
  });

  it('no-op edits change nothing (same object)', () => {
    let d = newDoc();
    d = editVariant(d, id0(d), 'nl', 'x');
    expect(editVariant(d, id0(d), 'nl', 'x')).toBe(d);
  });
});

describe('staleness', () => {
  it('generated text is in sync with its source, then stale after the source is edited', () => {
    let d = newDoc();
    d = editVariant(d, id0(d), 'nl', 'Hallo');
    d = applyGenerated(d, id0(d), 'en', 'Hello', { from: 'nl', srcRev: d.blocks[0].variants.nl.rev, engine: 't' });
    expect(staleness(d.blocks[0], 'en').stale).toBe(false);
    expect(staleness(d.blocks[0], 'nl').stale).toBe(false);
    d = editVariant(d, id0(d), 'nl', 'Hallo daar');
    expect(staleness(d.blocks[0], 'en')).toEqual({ stale: true, against: 'nl' });
    expect(staleness(d.blocks[0], 'nl').stale).toBe(false);
  });

  it('human-written text in the other language also goes stale, and is never auto-replaced by the model', () => {
    let d = newDoc();
    d = editVariant(d, id0(d), 'nl', 'Een');
    d = editVariant(d, id0(d), 'en', 'One');
    // en is newest, so nl is the stale one
    expect(staleness(d.blocks[0], 'nl')).toEqual({ stale: true, against: 'en' });
    expect(newestLanguage(d.blocks[0], d.languages)).toBe('en');
    d = editVariant(d, id0(d), 'nl', 'Eén');
    expect(staleness(d.blocks[0], 'en').stale).toBe(true);
    expect(staleness(d.blocks[0], 'nl').stale).toBe(false);
  });

  it('keepVariant clears staleness without touching text', () => {
    let d = newDoc();
    d = editVariant(d, id0(d), 'nl', 'Een');
    d = editVariant(d, id0(d), 'en', 'One');
    d = keepVariant(d, id0(d), 'nl');
    expect(staleness(d.blocks[0], 'nl').stale).toBe(false);
    expect(d.blocks[0].variants.nl.text).toBe('Een');
  });

  it('empty variants are never stale and never make others stale', () => {
    let d = newDoc();
    d = editVariant(d, id0(d), 'nl', 'Een');
    d = editVariant(d, id0(d), 'en', 'One');
    d = editVariant(d, id0(d), 'en', '');
    expect(staleness(d.blocks[0], 'nl').stale).toBe(false);
    expect(staleness(d.blocks[0], 'en').stale).toBe(false);
  });

  it('three languages: editing one marks both others stale', () => {
    let d = newDoc(['nl', 'en', 'de']);
    d = editVariant(d, id0(d), 'nl', 'Een');
    const r = d.blocks[0].variants.nl.rev;
    d = applyGenerated(d, id0(d), 'en', 'One', { from: 'nl', srcRev: r, engine: 't' });
    d = applyGenerated(d, id0(d), 'de', 'Eins', { from: 'nl', srcRev: r, engine: 't' });
    expect(['nl', 'en', 'de'].map((l) => staleness(d.blocks[0], l).stale)).toEqual([false, false, false]);
    d = editVariant(d, id0(d), 'de', 'Ein');
    expect(['nl', 'en', 'de'].map((l) => staleness(d.blocks[0], l).stale)).toEqual([true, true, false]);
  });
});

describe('structure', () => {
  it('editVariants edits several languages in one tick without making them stale against each other', () => {
    let d = newDoc();
    d = editVariants(d, id0(d), { nl: 'a', en: 'b' });
    expect(staleness(d.blocks[0], 'nl').stale).toBe(false);
    expect(staleness(d.blocks[0], 'en').stale).toBe(false);
  });

  it('splitBlock moves the tail to a new block in that language only', () => {
    let d = newDoc();
    d = editVariant(d, id0(d), 'nl', 'Eerste zin. Tweede zin.');
    const r = splitBlock(d, id0(d), 'nl', 'Eerste zin.'.length);
    expect(r.doc.blocks.map((b) => b.variants.nl?.text)).toEqual(['Eerste zin.', 'Tweede zin.']);
    expect(r.doc.blocks[1].variants.en).toBeUndefined();
    expect(r.id).toBe(r.doc.blocks[1].id);
  });

  it('mergeUp joins each language and drops the lower block', () => {
    let d = newDoc();
    d = editVariants(d, id0(d), { nl: 'een', en: 'one' });
    const second = splitBlock(d, id0(d), 'nl', 3); // empty tail -> new empty block
    let d2 = editVariants(second.doc, second.id, { nl: 'twee', en: 'two' });
    const m = mergeUp(d2, second.id)!;
    expect(m.doc.blocks).toHaveLength(1);
    expect(m.doc.blocks[0].variants.nl.text).toBe('een twee');
    expect(m.doc.blocks[0].variants.en.text).toBe('one two');
    expect(staleness(m.doc.blocks[0], 'nl').stale).toBe(false);
    expect(staleness(m.doc.blocks[0], 'en').stale).toBe(false);
  });

  it('pasting several paragraphs creates several blocks', () => {
    const d = newDoc();
    const r = pasteParagraphs(d, id0(d), 'nl', 0, 0, 'Een.\n\nTwee.\r\n\r\nDrie.');
    expect(r.doc.blocks.map((b) => b.variants.nl?.text)).toEqual(['Een.', 'Twee.', 'Drie.']);
    expect(r.lastId).toBe(r.doc.blocks[2].id);
  });

  it('pasting into the middle keeps the text after the caret at the end', () => {
    let d = newDoc();
    d = editVariant(d, id0(d), 'nl', 'ABCD');
    const r = pasteParagraphs(d, id0(d), 'nl', 2, 2, 'x\n\ny');
    expect(r.doc.blocks.map((b) => b.variants.nl?.text)).toEqual(['ABx', 'yCD']);
  });

  it('removeLanguage drops that language everywhere', () => {
    let d = newDoc();
    d = editVariants(d, id0(d), { nl: 'a', en: 'b' });
    d = removeLanguage(d, 'en');
    expect(d.languages).toEqual(['nl']);
    expect(d.blocks[0].variants.en).toBeUndefined();
    expect(removeLanguage(d, 'nl').languages).toEqual(['nl']); // can't remove the last one
  });
});

describe('anchors and pureAppend', () => {
  const setup = () => {
    let d = newDoc();
    d = editVariant(d, id0(d), 'nl', 'Eerste.');
    d = applyGenerated(d, id0(d), 'en', 'First.', { from: 'nl', srcRev: d.blocks[0].variants.nl.rev, engine: 't' });
    return d;
  };

  it('no anchor while a variant has nothing to be out of step with', () => {
    const d0 = newDoc();
    const d = editVariant(editVariant(d0, id0(d0), 'nl', 'x'), id0(d0), 'nl', 'xy');
    expect(d.blocks[0].variants.nl.anchor).toBeUndefined();
  });

  it('first edit of an in-sync variant records the previous text; later edits keep it', async () => {
    let d = setup();
    d = editVariant(d, id0(d), 'en', 'First. Two');
    d = editVariant(d, id0(d), 'en', 'First. Two three.');
    const { pureAppend } = await import('../src/core/doc');
    expect(d.blocks[0].variants.en.anchor).toBe('First.');
    expect(pureAppend(d.blocks[0], 'en', 'nl')).toEqual({ added: 'Two three.', joiner: ' ' });
  });

  it('is null for rewrites and for already-synced text', async () => {
    const { pureAppend } = await import('../src/core/doc');
    let d = setup();
    expect(pureAppend(d.blocks[0], 'en', 'nl')).toBeNull();
    d = editVariant(d, id0(d), 'en', 'Zero. First.');
    expect(pureAppend(d.blocks[0], 'en', 'nl')).toBeNull();
  });

  it('keeping the stale side settles the anchor', () => {
    let d = setup();
    d = editVariant(d, id0(d), 'en', 'First. More.');
    d = keepVariant(d, id0(d), 'nl');
    expect(d.blocks[0].variants.en.anchor).toBeUndefined();
  });
});
