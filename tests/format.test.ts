import { describe, expect, it } from 'vitest';
import { applyGenerated, editVariant, newDoc } from '../src/core/doc';
import { exportInterleaved, exportLanguage } from '../src/core/export';
import { FormatError, parse, serialize } from '../src/core/format';

describe('file format', () => {
  it('round-trips a document with provenance', () => {
    let d = newDoc(['nl', 'en'], 'Mijn tekst');
    d = editVariant(d, d.blocks[0].id, 'nl', 'Hallo');
    d = applyGenerated(d, d.blocks[0].id, 'en', 'Hello', { from: 'nl', srcRev: 1, engine: 'ollama:x', at: '2026-01-01T00:00:00Z' });
    const back = parse(serialize(d));
    expect(back).toEqual(d);
  });

  it('rejects other JSON and bad versions with readable errors', () => {
    expect(() => parse('nope')).toThrow(FormatError);
    expect(() => parse('{"a":1}')).toThrow(/not a Simulangue/);
    expect(() => parse('{"format":"simulangue","version":9,"languages":["nl"],"blocks":[]}')).toThrow(/too old/);
  });

  it('repairs missing optional fields and keeps unknown languages', () => {
    const d = parse(JSON.stringify({
      format: 'simulangue', version: 1, languages: ['nl'],
      blocks: [{ id: 'b1', variants: { nl: { text: 'x' }, fr: { text: 'y', origin: 'bogus' } } }],
    }));
    expect(d.languages).toEqual(['nl', 'fr']);
    expect(d.blocks[0].variants.fr.origin).toBe('authored');
    expect(d.blocks[0].seq).toBeGreaterThanOrEqual(1);
  });

  it('exports one language and interleaved markdown', () => {
    let d = newDoc(['nl', 'en'], 'T');
    d = editVariant(d, d.blocks[0].id, 'nl', 'Een');
    d = editVariant(d, d.blocks[0].id, 'en', 'One');
    expect(exportLanguage(d, 'nl')).toBe('Een\n');
    expect(exportInterleaved(d)).toContain('**nl** Een');
    expect(exportInterleaved(d)).toContain('**en** One');
  });
});
