/** How the text in a variant came to be. */
export type Origin = 'authored' | 'generated' | 'edited' | 'mixed';

/**
 * One language's text for one block, plus the bookkeeping that lets us tell
 * whether it still matches the other languages.
 *
 * `rev` and `ack` are values of a per-block logical clock (Block.seq):
 *  - rev: the clock value of the human edit this text descends from.
 *         A generated variant copies the rev of the variant it was generated from.
 *  - ack: the newest rev (in any language) this variant is known to be reconciled with.
 * A variant is stale when some other variant has rev > ack.
 *
 * origin 'mixed' = human text with machine-translated additions appended to it.
 */
export interface Variant {
  text: string;
  origin: Origin;
  rev: number;
  ack: number;
  /** Language the text was generated from (kept after human edits, as history). */
  from?: string;
  /** Translation engine label, e.g. "ollama:qwen2.5:7b". */
  engine?: string;
  /** ISO timestamp of generation. */
  at?: string;
  /**
   * Text of this variant the last time the other languages matched it. Present only while
   * the others are out of date; lets us tell "new text was appended" from "text was rewritten".
   */
  anchor?: string;
  /** `rev` the anchor text had. */
  anchorRev?: number;
}

export interface Block {
  id: string;
  /** Highest clock value handed out in this block. */
  seq: number;
  variants: Record<string, Variant>;
}

export interface SimDoc {
  format: 'simulangue';
  version: 1;
  title: string;
  /** BCP-47 tags, in column order. */
  languages: string[];
  blocks: Block[];
}
