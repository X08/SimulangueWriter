import { useLayoutEffect, useRef } from 'preact/hooks';
import * as A from '../app/actions';
import { nonEmpty } from '../core/doc';
import { languageName } from '../core/languages';
import type { Variant } from '../core/types';

export interface CellProps {
  blockId: string;
  lang: string;
  languages: string[];
  index: number;
  variant: Variant | undefined;
  /** Language this cell is out of date against, if any. */
  staleAgainst: string | undefined;
  /** The language it is out of date against only gained text at its end: that text can be translated and appended. */
  canAppend: boolean;
  /** Newest other language with text, used by the "translate" button on empty cells. */
  sourceLang: string | undefined;
  busy: boolean;
  error: string | undefined;
}

function autosize(el: HTMLTextAreaElement) {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

export function Cell(p: CellProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const text = p.variant?.text ?? '';
  const has = nonEmpty(p.variant);

  useLayoutEffect(() => {
    if (ref.current) autosize(ref.current);
  }, [text]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== w) {
        w = el.clientWidth;
        autosize(el);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const state = p.error ? 'error' : p.busy ? 'busy' : p.staleAgainst ? 'stale' : has ? p.variant!.origin : 'empty';

  const onKeyDown = (e: KeyboardEvent) => {
    const el = e.currentTarget as HTMLTextAreaElement;
    if (e.isComposing) return;
    const { selectionStart: s, selectionEnd: t, value } = el;
    const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;

    if (e.key === 'Enter' && plain) {
      e.preventDefault();
      A.split(p.blockId, p.lang, s);
    } else if (e.key === 'Backspace' && plain && s === 0 && t === 0) {
      const row = (el.closest('.row') as HTMLElement | null);
      const allEmpty = [...(row?.querySelectorAll('textarea') ?? [])].every((x) => (x as HTMLTextAreaElement).value === '');
      if (allEmpty) {
        e.preventDefault();
        A.removeRow(p.blockId, p.lang);
      } else if (value === '') {
        // empty cell, but other languages have text: leave it alone
      }
    } else if (e.key === 'ArrowUp' && plain && s === 0 && t === 0) {
      const prev = (el.closest('.row')?.previousElementSibling as HTMLElement | null)?.dataset.block;
      if (prev) { e.preventDefault(); A.focusCell(prev, p.lang, 'end'); }
    } else if (e.key === 'ArrowDown' && plain && s === value.length && t === value.length) {
      const next = (el.closest('.row')?.nextElementSibling as HTMLElement | null)?.dataset.block;
      if (next) { e.preventDefault(); A.focusCell(next, p.lang, 0); }
    } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const lang = p.languages[p.index + (e.key === 'ArrowLeft' ? -1 : 1)];
      if (lang) { e.preventDefault(); A.focusCell(p.blockId, lang, s ?? 0); }
    } else if (e.key === 'Backspace' && e.altKey && s === 0) {
      e.preventDefault();
      A.mergeRowUp(p.blockId, p.lang);
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    const el = e.currentTarget as HTMLTextAreaElement;
    const data = e.clipboardData?.getData('text/plain') ?? '';
    if (/\n\s*\n/.test(data.replace(/\r\n?/g, '\n'))) {
      e.preventDefault();
      A.paste(p.blockId, p.lang, el.selectionStart, el.selectionEnd, data);
    }
  };

  const meta = (() => {
    if (p.error) return <span class="chip err" title={p.error}>translation failed: {p.error}</span>;
    if (p.busy) return <span class="chip busy">translating…</span>;
    if (p.staleAgainst)
      return (
        <span class="chip stale">
          {p.canAppend ? `${languageName(p.staleAgainst)} has new text` : `out of date: ${languageName(p.staleAgainst)} changed`}
        </span>
      );
    if (!has) return null;
    const v = p.variant!;
    if (v.origin === 'generated')
      return <span class="chip gen" title={v.at ? `${v.engine ?? ''} · ${v.at}` : v.engine}>machine · {v.engine ?? '?'}</span>;
    if (v.origin === 'edited') return <span class="chip edited">machine, edited by you</span>;
    if (v.origin === 'mixed') return <span class="chip edited" title={v.engine}>yours + machine additions</span>;
    return <span class="chip written">written by you</span>;
  })();

  return (
    <div class="cell" data-state={state}>
      <textarea
        ref={ref}
        data-cell={`${p.blockId}:${p.lang}`}
        lang={p.lang}
        rows={1}
        value={text}
        placeholder={`Write in ${languageName(p.lang)}…`}
        spellcheck
        onInput={(e) => A.edit(p.blockId, p.lang, (e.currentTarget as HTMLTextAreaElement).value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      />
      <div class="meta">
        {meta}
        <span class="acts">
          {p.error && <button onClick={() => A.translateCell(p.blockId, p.lang)}>Retry</button>}
          {!p.error && p.staleAgainst && (
            <>
              {p.canAppend && (
                <button class="primary" onClick={() => A.appendNew(p.blockId, p.staleAgainst!, p.lang)} title="Translate only the new text and add it after your existing text">
                  Add new text
                </button>
              )}
              <button onClick={() => A.translateCell(p.blockId, p.lang, p.staleAgainst)} title={`Translate everything again from ${languageName(p.staleAgainst)}, replacing this text`}>
                Regenerate
              </button>
              <button onClick={() => A.keep(p.blockId, p.lang)} title="This text is still right; stop flagging it">
                Keep
              </button>
            </>
          )}
          {!p.error && !p.staleAgainst && !has && p.sourceLang && (
            <button onClick={() => A.translateCell(p.blockId, p.lang, p.sourceLang)}>
              Translate from {languageName(p.sourceLang)}
            </button>
          )}
          {!p.error && !p.staleAgainst && has && p.sourceLang && !p.busy && (
            <button class="quiet" onClick={() => A.translateCell(p.blockId, p.lang)} title="Translate this again">
              ↻
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
