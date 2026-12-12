import { memo } from 'preact/compat';
import * as A from '../app/actions';
import { newestLanguage, nonEmpty, pureAppend, staleness } from '../core/doc';
import { cellKey } from '../core/sync';
import type { Block } from '../core/types';
import { Cell } from './Cell';

export interface RowProps {
  block: Block;
  languages: string[];
  /** keys "blockId:lang" currently translating / failed, restricted to this block */
  busy: string;
  errors: string;
}

function RowImpl({ block, languages, busy, errors }: RowProps) {
  const busySet = new Set(busy ? busy.split('|') : []);
  const errMap = errors ? (JSON.parse(errors) as Record<string, string>) : {};
  const newest = newestLanguage(block, languages);
  return (
    <div class="row" data-block={block.id} style={{ '--cols': languages.length }}>
      <div class="gutter">
        <button title="Add an empty block below" onClick={() => A.addBlockBelow(block.id, languages[0])}>+</button>
        <button title="Merge into the block above (Alt+Backspace at the start of a cell)" onClick={() => A.mergeRowUp(block.id, languages[0])}>⤒</button>
        <button title="Delete this block in all languages" onClick={() => A.removeRow(block.id, languages[0])}>×</button>
      </div>
      {languages.map((lang, i) => {
        const key = cellKey(block.id, lang);
        const others = languages.filter((l) => l !== lang && nonEmpty(block.variants[l]));
        const against = staleness(block, lang).against;
        return (
          <Cell
            key={lang}
            blockId={block.id}
            lang={lang}
            languages={languages}
            index={i}
            variant={block.variants[lang]}
            staleAgainst={against}
            canAppend={!!against && pureAppend(block, against, lang) !== null}
            sourceLang={newest && newest !== lang && others.includes(newest) ? newest : others[0]}
            busy={busySet.has(key)}
            error={errMap[key]}
          />
        );
      })}
    </div>
  );
}

export const Row = memo(RowImpl, (a, b) => a.block === b.block && a.languages === b.languages && a.busy === b.busy && a.errors === b.errors);
