import { useEffect, useMemo, useState } from 'preact/hooks';
import * as A from '../app/actions';
import { useStore } from '../app/store';
import type { AppState } from '../app/store';
import { COMMON_LANGUAGES, languageName } from '../core/languages';
import { nonEmpty } from '../core/doc';
import { ConfirmDialog } from './Confirm';
import { Row } from './Row';
import { SettingsDialog } from './Settings';

const sel = {
  doc: (s: AppState) => s.doc,
  dirty: (s: AppState) => s.dirty,
  path: (s: AppState) => s.path,
  settings: (s: AppState) => s.settings,
  pending: (s: AppState) => s.pending,
  busy: (s: AppState) => s.busy,
  errors: (s: AppState) => s.errors,
  dialog: (s: AppState) => s.dialog,
  toast: (s: AppState) => s.toast,
};

const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

export function App() {
  const doc = useStore(sel.doc);
  const dirty = useStore(sel.dirty);
  const path = useStore(sel.path);
  const settings = useStore(sel.settings);
  const pending = useStore(sel.pending);
  const busy = useStore(sel.busy);
  const errors = useStore(sel.errors);
  const dialog = useStore(sel.dialog);
  const toast = useStore(sel.toast);
  const [newLang, setNewLang] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); void A.saveDocument(e.shiftKey); }
      else if (k === 'o') { e.preventDefault(); void A.openDocument(); }
      else if (k === 'n') { e.preventDefault(); void A.newDocument(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Per-row strings so unchanged rows can skip rendering.
  const perBlock = useMemo(() => {
    const busyBy: Record<string, string[]> = {};
    for (const k of busy) (busyBy[k.slice(0, k.indexOf(':'))] ??= []).push(k);
    const errBy: Record<string, Record<string, string>> = {};
    for (const [k, v] of Object.entries(errors)) (errBy[k.slice(0, k.indexOf(':'))] ??= {})[k] = v;
    return { busyBy, errBy };
  }, [busy, errors]);

  const counts = doc.languages.map((l) => ({
    lang: l,
    words: doc.blocks.reduce((n, b) => n + (nonEmpty(b.variants[l]) ? words(b.variants[l].text) : 0), 0),
  }));
  const errorCount = Object.keys(errors).length;

  const addLang = () => {
    if (newLang.trim()) { A.addLang(newLang.trim()); setNewLang(''); }
  };

  return (
    <div class="app">
      <header class="toolbar">
        <input
          class="title"
          value={doc.title}
          aria-label="Document title"
          onInput={(e) => A.rename((e.currentTarget as HTMLInputElement).value)}
        />
        <span class="dirty" title={dirty ? 'Unsaved changes' : path ?? 'Saved'}>{dirty ? '● unsaved' : ''}</span>
        <div class="spacer" />
        <button onClick={() => void A.newDocument()} title="New (Ctrl+N)">New</button>
        <button onClick={() => void A.openDocument()} title="Open (Ctrl+O)">Open</button>
        <button class="primary" onClick={() => void A.saveDocument()} title="Save (Ctrl+S). Ctrl+Shift+S: save as">Save</button>
        <details class="menu">
          <summary>Export</summary>
          <div class="menu-body">
            {doc.languages.map((l) => (
              <button onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; void A.exportAs({ lang: l }); }}>
                {languageName(l)} only (.md)
              </button>
            ))}
            <button onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; void A.exportAs('interleaved'); }}>
              All languages, interleaved (.md)
            </button>
          </div>
        </details>
        <span class="sep" />
        <label class="toggle" title="Translate automatically after you stop typing. Text you wrote or edited is never overwritten automatically.">
          <input type="checkbox" checked={settings.autoTranslate} onChange={(e) => A.updateSettings({ autoTranslate: (e.currentTarget as HTMLInputElement).checked })} />
          Auto-translate
        </label>
        <button onClick={A.syncAll} title="Fill every empty cell and refresh every out-of-date machine translation">Sync all</button>
        <button onClick={A.openSettings}>Settings</button>
      </header>

      <div class="langbar" style={{ '--cols': doc.languages.length }}>
        <div class="gutter-spacer" />
        {doc.languages.map((l, i) => (
          <div class="colhead">
            <span class="langname">{languageName(l)}</span>
            <code>{l}</code>
            <span class="count">{counts[i].words} words</span>
            <span class="colbtns">
              <button disabled={i === 0} onClick={() => A.moveLang(l, -1)} title="Move left">◀</button>
              <button disabled={i === doc.languages.length - 1} onClick={() => A.moveLang(l, 1)} title="Move right">▶</button>
              <button disabled={doc.languages.length <= 1} onClick={() => void A.removeLang(l)} title="Remove this language">×</button>
            </span>
          </div>
        ))}
      </div>

      <main class="sheet">
        {doc.blocks.map((b) => (
          <Row
            key={b.id}
            block={b}
            languages={doc.languages}
            busy={(perBlock.busyBy[b.id] ?? []).join('|')}
            errors={perBlock.errBy[b.id] ? JSON.stringify(perBlock.errBy[b.id]) : ''}
          />
        ))}
        <button class="addrow" onClick={() => A.addBlockBelow(doc.blocks[doc.blocks.length - 1].id, doc.languages[0])}>
          + new block
        </button>
      </main>

      <footer class="status">
        <span>{pending > 0 ? `Translating ${pending}…` : errorCount ? `${errorCount} translation${errorCount > 1 ? 's' : ''} failed` : 'Ready'}</span>
        <span class="spacer" />
        <span class="addlang">
          <input
            list="langs"
            placeholder="Add language (e.g. de, fr, pt-BR)"
            value={newLang}
            onInput={(e) => setNewLang((e.currentTarget as HTMLInputElement).value)}
            onKeyDown={(e) => e.key === 'Enter' && addLang()}
          />
          <datalist id="langs">
            {COMMON_LANGUAGES.filter((l) => !doc.languages.includes(l)).map((l) => <option value={l}>{languageName(l)}</option>)}
          </datalist>
          <button onClick={addLang}>Add</button>
        </span>
        <span class="engine">{settings.provider === 'mock' ? 'demo engine' : settings.provider}</span>
      </footer>

      {toast && <div class="toast" role="status">{toast}</div>}
      {dialog?.kind === 'settings' && <SettingsDialog />}
      {dialog?.kind === 'confirm' && <ConfirmDialog message={dialog.message} confirmLabel={dialog.confirmLabel} resolve={dialog.resolve} />}
    </div>
  );
}
