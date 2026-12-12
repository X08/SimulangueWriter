import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editVariant, newDoc, staleness } from '../src/core/doc';
import type { Provider } from '../src/core/providers';
import { SyncEngine } from '../src/core/sync';
import type { SimDoc } from '../src/core/types';

function setup(opts: { delay?: number; fail?: boolean } = {}) {
  let doc = newDoc(['nl', 'en']);
  const calls: Array<{ text: string; from: string; to: string; ctx: number }> = [];
  const provider: Provider = {
    id: 't',
    async translate(r) {
      calls.push({ text: r.text, from: r.from, to: r.to, ctx: r.context?.length ?? 0 });
      if (opts.delay) await new Promise((res) => setTimeout(res, opts.delay));
      if (opts.fail) throw new Error('boom');
      return { text: `<${r.to}>${r.text}`, engine: 't' };
    },
  };
  let state = { pending: 0, errors: {} as Record<string, string> };
  const engine = new SyncEngine({
    getDoc: () => doc,
    update: (fn) => { doc = fn(doc); },
    getProvider: () => provider,
    autoTranslate: () => true,
    debounceMs: () => 100,
    onState: (s) => { state = s; },
  });
  const edit = (lang: string, text: string, blockId = doc.blocks[0].id) => {
    doc = editVariant(doc, blockId, lang, text);
    engine.notifyEdited(blockId, lang);
  };
  return { engine, edit, calls, get doc(): SimDoc { return doc; }, set doc(d: SimDoc) { doc = d; }, get state() { return state; } };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('SyncEngine', () => {
  it('debounces typing and fills the empty language once', async () => {
    const t = setup();
    t.edit('nl', 'H');
    await vi.advanceTimersByTimeAsync(50);
    t.edit('nl', 'Ha');
    await vi.advanceTimersByTimeAsync(50);
    t.edit('nl', 'Hallo');
    await vi.advanceTimersByTimeAsync(200);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]).toMatchObject({ text: 'Hallo', from: 'nl', to: 'en' });
    expect(t.doc.blocks[0].variants.en).toMatchObject({ text: '<en>Hallo', origin: 'generated', from: 'nl' });
    expect(staleness(t.doc.blocks[0], 'en').stale).toBe(false);
  });

  it('re-translates generated text after the source changes', async () => {
    const t = setup();
    t.edit('nl', 'Hallo');
    await vi.advanceTimersByTimeAsync(200);
    t.edit('nl', 'Hallo daar');
    await vi.advanceTimersByTimeAsync(200);
    expect(t.doc.blocks[0].variants.en.text).toBe('<en>Hallo daar');
  });

  it('never overwrites human-written text automatically; it just becomes stale', async () => {
    const t = setup();
    t.edit('nl', 'Hallo');
    await vi.advanceTimersByTimeAsync(200);
    t.edit('en', 'Hi there'); // human edits the generated English -> origin "edited"
    await vi.advanceTimersByTimeAsync(200);
    const before = t.calls.length; // en edit triggers nl? nl is authored -> must not be replaced
    t.edit('nl', 'Hallo allemaal');
    await vi.advanceTimersByTimeAsync(200);
    expect(t.calls.length).toBe(before); // nothing new: en is edited, so protected
    expect(t.doc.blocks[0].variants.en.text).toBe('Hi there');
    expect(staleness(t.doc.blocks[0], 'en')).toEqual({ stale: true, against: 'nl' });
  });

  it('drops a result if the source changed while the request was in flight', async () => {
    const t = setup({ delay: 500 });
    t.edit('nl', 'Eerste');
    await vi.advanceTimersByTimeAsync(150); // request starts
    t.edit('nl', 'Tweede'); // human keeps typing
    await vi.advanceTimersByTimeAsync(400); // first request resolves -> must be dropped
    expect(t.doc.blocks[0].variants.en).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1000); // second run completes
    expect(t.doc.blocks[0].variants.en.text).toBe('<en>Tweede');
  });

  it('records provider failures per cell and leaves the document alone', async () => {
    const t = setup({ fail: true });
    t.edit('nl', 'Hallo');
    await vi.advanceTimersByTimeAsync(300);
    expect(Object.values(t.state.errors)).toEqual(['boom']);
    expect(t.doc.blocks[0].variants.en).toBeUndefined();
    expect(t.state.pending).toBe(0);
  });

  it('passes preceding aligned paragraphs as context', async () => {
    const t = setup();
    t.edit('nl', 'Een');
    await vi.advanceTimersByTimeAsync(200);
    const { insertBlockAfter } = await import('../src/core/doc');
    const ins = insertBlockAfter(t.doc, t.doc.blocks[0].id);
    t.doc = ins.doc;
    t.edit('nl', 'Twee', ins.id);
    await vi.advanceTimersByTimeAsync(200);
    expect(t.calls.at(-1)).toMatchObject({ text: 'Twee', ctx: 1 });
  });

  it('syncAll fills every gap from the newest language of each block', async () => {
    const t = setup();
    t.doc = editVariant(t.doc, t.doc.blocks[0].id, 'nl', 'Een');
    t.engine.syncAll();
    await vi.advanceTimersByTimeAsync(10);
    expect(t.doc.blocks[0].variants.en.text).toBe('<en>Een');
  });
});

describe('appending to one language while the other holds human text', () => {
  async function scenario() {
    const t = setup();
    t.edit('nl', 'Eerste zin.'); // human Dutch
    await vi.advanceTimersByTimeAsync(200); // English generated: "<en>Eerste zin."
    return t;
  }

  it('translates only the new English text and appends it to the Dutch', async () => {
    const t = await scenario();
    const en = t.doc.blocks[0].variants.en.text;
    t.edit('en', en + ' And a second sentence.');
    await vi.advanceTimersByTimeAsync(300);
    expect(t.calls.at(-1)).toMatchObject({ text: 'And a second sentence.', from: 'en', to: 'nl', ctx: 1 });
    const nl = t.doc.blocks[0].variants.nl;
    expect(nl.text).toBe('Eerste zin. <nl>And a second sentence.');
    expect(nl.origin).toBe('mixed');
    expect(staleness(t.doc.blocks[0], 'nl').stale).toBe(false);
    expect(staleness(t.doc.blocks[0], 'en').stale).toBe(false);
    expect(t.doc.blocks[0].variants.en.anchor).toBeUndefined(); // settled
  });

  it('keeps working for repeated appends, sending only what is new each time', async () => {
    const t = await scenario();
    t.edit('en', t.doc.blocks[0].variants.en.text + ' Two.');
    await vi.advanceTimersByTimeAsync(300);
    t.edit('en', t.doc.blocks[0].variants.en.text + ' Three.');
    await vi.advanceTimersByTimeAsync(300);
    expect(t.calls.slice(-2).map((c) => c.text)).toEqual(['Two.', 'Three.']);
    expect(t.doc.blocks[0].variants.nl.text).toBe('Eerste zin. <nl>Two. <nl>Three.');
  });

  it('does not append when the middle of the text was rewritten; the Dutch stays untouched and out of date', async () => {
    const t = await scenario();
    const before = t.calls.length;
    t.edit('en', t.doc.blocks[0].variants.en.text.replace('Eerste', 'Changed'));
    await vi.advanceTimersByTimeAsync(300);
    expect(t.calls.length).toBe(before);
    expect(t.doc.blocks[0].variants.nl.text).toBe('Eerste zin.');
    expect(staleness(t.doc.blocks[0], 'nl')).toEqual({ stale: true, against: 'en' });
  });

  it('does not append when the Dutch itself was edited in the meantime (conflict)', async () => {
    const t = await scenario();
    t.edit('nl', 'Eerste zin, aangepast.');
    await vi.advanceTimersByTimeAsync(300); // regenerates generated English; clean slate
    const en = t.doc.blocks[0].variants.en.text;
    t.edit('en', en + ' New.');
    t.edit('nl', 'Weer anders.'); // human edits Dutch before the debounce fires
    await vi.advanceTimersByTimeAsync(300);
    expect(t.doc.blocks[0].variants.nl.text).toBe('Weer anders.');
  });

  it('drops the translation if the user keeps typing while it is in flight', async () => {
    const t = setup({ delay: 500 });
    t.edit('nl', 'Eerste.');
    await vi.advanceTimersByTimeAsync(800);
    t.edit('en', t.doc.blocks[0].variants.en.text + ' Two');
    await vi.advanceTimersByTimeAsync(150); // request for "Two" starts
    t.edit('en', t.doc.blocks[0].variants.en.text + ' and three.');
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.doc.blocks[0].variants.nl.text).toBe('Eerste. <nl>Two and three.');
  });
});
