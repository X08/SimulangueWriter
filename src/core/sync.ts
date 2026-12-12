import {
  applyAppended, applyGenerated, blockIndex, findBlock, newestLanguage, nonEmpty, pureAppend, staleness,
} from './doc';
import type { Provider } from './providers';
import type { ContextPair } from './providers/types';
import type { SimDoc } from './types';

export interface SyncHost {
  getDoc(): SimDoc;
  /** Apply a pure doc transformation to the live document. */
  update(fn: (doc: SimDoc) => SimDoc): void;
  getProvider(): Provider;
  autoTranslate(): boolean;
  debounceMs(): number;
  /** Called whenever the set of running jobs or an error changes. */
  onState(s: { pending: number; errors: Record<string, string>; busy: string[] }): void;
}

const MAX_CONCURRENT = 2;
const CONTEXT_BLOCKS = 3;

export const cellKey = (blockId: string, lang: string) => `${blockId}:${lang}`;

/**
 * Keeps language variants in step.
 *
 * After a pause in typing, for every other language:
 *  - empty or machine-generated cell: translate the whole paragraph into it;
 *  - cell with human text, and the edited language only gained text at its end:
 *    translate just the new text and append it (the human text is kept as is);
 *  - anything else: leave it, it shows as out of date and the user decides.
 */
export class SyncEngine {
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private tokens = new Map<string, number>();
  private running = 0;
  private waiting: Array<() => void> = [];
  private errors: Record<string, string> = {};
  private inflight = new Set<string>();
  private tokenCounter = 0;

  constructor(private host: SyncHost) {}

  /** Call after a human edit of (blockId, lang). */
  notifyEdited(blockId: string, lang: string): void {
    if (!this.host.autoTranslate()) return;
    const key = cellKey(blockId, lang);
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        this.autoFill(blockId, lang);
      }, this.host.debounceMs()),
    );
  }

  autoFill(blockId: string, from: string): void {
    const doc = this.host.getDoc();
    const b = findBlock(doc, blockId);
    if (!b || !nonEmpty(b.variants[from])) return;
    for (const to of doc.languages) {
      if (to === from) continue;
      const tv = b.variants[to];
      const stale = staleness(b, to).stale;
      if (!nonEmpty(tv) || tv.origin === 'generated') {
        if (!nonEmpty(tv) || stale) void this.translateCell(blockId, from, to);
      } else if (stale && pureAppend(b, from, to)) {
        void this.appendNew(blockId, from, to);
      }
    }
  }

  /** Fill every gap, refresh stale machine translations and append pending additions. */
  syncAll(): void {
    const doc = this.host.getDoc();
    for (const b of doc.blocks) {
      const from = newestLanguage(b, doc.languages);
      if (from) this.autoFill(b.id, from);
    }
  }

  cancelAll(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.tokens.clear(); // in-flight results will be dropped
    this.inflight.clear();
    this.errors = {};
    this.emit();
  }

  clearError(blockId: string, lang: string): void {
    delete this.errors[cellKey(blockId, lang)];
    this.emit();
  }

  /**
   * Translate one whole cell. Without `force`, a result is dropped if the human touched the
   * source or the target while the request was running.
   */
  async translateCell(blockId: string, from: string, to: string, opts: { force?: boolean } = {}): Promise<void> {
    const doc0 = this.host.getDoc();
    const b0 = findBlock(doc0, blockId);
    const src0 = b0?.variants[from];
    if (!b0 || !nonEmpty(src0)) return;
    const { rev: srcRev, text: srcText } = src0;
    const tgt0 = b0.variants[to];
    const context = this.buildContext(doc0, blockId, from, to);

    await this.job(cellKey(blockId, to), async (current) => {
      const res = await this.host.getProvider().translate({ text: srcText, from, to, context });
      if (!current()) return;
      const b = findBlock(this.host.getDoc(), blockId);
      if (!b) return;
      const src = b.variants[from];
      const tgt = b.variants[to];
      if (!opts.force) {
        if (!src || src.rev !== srcRev || src.text !== srcText) return; // source moved on; a newer run is coming
        if ((tgt?.text ?? '') !== (tgt0?.text ?? '') || (tgt?.rev ?? 0) !== (tgt0?.rev ?? 0)) return; // human touched target
      }
      if (!res.text.trim()) throw new Error('The translator returned an empty result.');
      this.host.update((d) => applyGenerated(d, blockId, to, res.text, { from, srcRev, engine: res.engine }));
    });
  }

  /**
   * `from` gained text at its end that `to` doesn't have yet: translate only that text and
   * append it to `to`, leaving what is already in `to` untouched.
   */
  async appendNew(blockId: string, from: string, to: string): Promise<void> {
    const doc0 = this.host.getDoc();
    const b0 = findBlock(doc0, blockId);
    const plan = b0 && pureAppend(b0, from, to);
    if (!b0 || !plan) return;
    const src0 = b0.variants[from];
    const tgt0 = b0.variants[to];
    // The paragraph so far, in both languages, is the most useful context for the addition.
    const context = [...this.buildContext(doc0, blockId, from, to), { src: src0.anchor!, tgt: tgt0.text }];

    await this.job(cellKey(blockId, to), async (current) => {
      const res = await this.host.getProvider().translate({ text: plan.added, from, to, context });
      if (!current()) return;
      const b = findBlock(this.host.getDoc(), blockId);
      if (!b) return;
      const src = b.variants[from];
      const tgt = b.variants[to];
      if (!src || src.rev !== src0.rev || src.text !== src0.text) return;
      if (!tgt || tgt.rev !== tgt0.rev || tgt.text !== tgt0.text) return;
      if (!res.text.trim()) throw new Error('The translator returned an empty result.');
      this.host.update((d) =>
        applyAppended(d, blockId, to, res.text, { from, srcRev: src0.rev, engine: res.engine, joiner: plan.joiner }),
      );
    });
  }

  private async job(key: string, work: (current: () => boolean) => Promise<void>): Promise<void> {
    const token = ++this.tokenCounter;
    this.tokens.set(key, token);
    this.inflight.add(key);
    delete this.errors[key];
    this.emit();
    const current = () => this.tokens.get(key) === token;

    await this.acquire();
    try {
      if (!current()) return; // superseded or cancelled while queued
      await work(current);
    } catch (e) {
      if (current()) this.errors[key] = e instanceof Error ? e.message : String(e);
    } finally {
      this.release();
      if (current()) {
        this.tokens.delete(key);
        this.inflight.delete(key);
      }
      this.emit();
    }
  }

  private buildContext(doc: SimDoc, blockId: string, from: string, to: string): ContextPair[] {
    const i = blockIndex(doc, blockId);
    const out: ContextPair[] = [];
    for (let j = i - 1; j >= 0 && out.length < CONTEXT_BLOCKS; j--) {
      const s = doc.blocks[j].variants[from];
      const t = doc.blocks[j].variants[to];
      if (nonEmpty(s) && nonEmpty(t)) out.unshift({ src: s.text, tgt: t.text });
    }
    return out;
  }

  private acquire(): Promise<void> {
    if (this.running < MAX_CONCURRENT) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.waiting.push(() => { this.running++; resolve(); }));
  }

  private release(): void {
    this.running--;
    this.waiting.shift()?.();
  }

  private emit(): void {
    this.host.onState({ pending: this.inflight.size, errors: { ...this.errors }, busy: [...this.inflight] });
  }
}
