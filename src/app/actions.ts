import {
  addLanguage, blockIndex, deleteBlock, editVariant, findBlock, insertBlockAfter, keepVariant, mergeUp,
  moveLanguage, newDoc, newestLanguage, nonEmpty, pasteParagraphs, removeLanguage, setTitle, splitBlock, staleness,
} from '../core/doc';
import { exportInterleaved, exportLanguage, safeFileName } from '../core/export';
import { FILE_EXTENSION, FormatError, parse, serialize } from '../core/format';
import { languageName } from '../core/languages';
import { makeProvider } from '../core/providers';
import { mergeSettings, type Settings } from '../core/settings';
import { SyncEngine } from '../core/sync';
import type { SimDoc } from '../core/types';
import { pickAndReadFile, setWindowTitle, writeFile } from './platform';
import { store } from './store';

const SETTINGS_KEY = 'simulangue.settings.v1';
const DRAFT_KEY = 'simulangue.draft.v1';

// ---------- sync engine wiring ----------

export const engine = new SyncEngine({
  getDoc: () => store.get().doc,
  update: (fn) => store.set((s) => ({ ...s, doc: fn(s.doc), dirty: true })),
  getProvider: () => makeProvider(store.get().settings),
  autoTranslate: () => store.get().settings.autoTranslate,
  debounceMs: () => store.get().settings.debounceMs,
  onState: ({ pending, errors, busy }) => store.set((s) => ({ ...s, pending, errors, busy })),
});

const setDoc = (fn: (d: SimDoc) => SimDoc, dirty = true) =>
  store.set((s) => {
    const doc = fn(s.doc);
    return doc === s.doc ? s : { ...s, doc, dirty: s.dirty || dirty };
  });

// ---------- toast / confirm ----------

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(message: string, ms = 4000): void {
  store.set((s) => ({ ...s, toast: message }));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => store.set((s) => ({ ...s, toast: null })), ms);
}

export function ask(message: string, confirmLabel = 'Continue'): Promise<boolean> {
  return new Promise((resolve) => {
    store.set((s) => ({
      ...s,
      dialog: {
        kind: 'confirm',
        message,
        confirmLabel,
        resolve: (ok) => {
          store.set((st) => ({ ...st, dialog: null }));
          resolve(ok);
        },
      },
    }));
  });
}

export const openSettings = () => store.set((s) => ({ ...s, dialog: { kind: 'settings' } }));
export const closeDialog = () => store.set((s) => ({ ...s, dialog: null }));

// ---------- focus ----------

export function focusCell(blockId: string, lang: string, pos: number | 'end' = 'end', tries = 8): void {
  const el = document.querySelector<HTMLTextAreaElement>(`[data-cell="${blockId}:${lang}"]`);
  if (!el) {
    if (tries > 0) requestAnimationFrame(() => focusCell(blockId, lang, pos, tries - 1));
    return;
  }
  el.focus();
  const p = pos === 'end' ? el.value.length : Math.min(pos, el.value.length);
  el.setSelectionRange(p, p);
}

// ---------- editing ----------

export function edit(blockId: string, lang: string, text: string): void {
  setDoc((d) => editVariant(d, blockId, lang, text));
  engine.notifyEdited(blockId, lang);
}

export function split(blockId: string, lang: string, caret: number): void {
  const r = splitBlock(store.get().doc, blockId, lang, caret);
  setDoc(() => r.doc);
  engine.notifyEdited(blockId, lang);
  engine.notifyEdited(r.id, lang);
  focusCell(r.id, lang, 0);
}

export function paste(blockId: string, lang: string, start: number, end: number, text: string): void {
  const r = pasteParagraphs(store.get().doc, blockId, lang, start, end, text);
  setDoc(() => r.doc);
  for (const id of r.touched) engine.notifyEdited(id, lang);
  focusCell(r.lastId, lang, r.caret);
}

export function addBlockBelow(blockId: string, lang: string): void {
  const r = insertBlockAfter(store.get().doc, blockId);
  setDoc(() => r.doc);
  focusCell(r.id, lang, 0);
}

export function removeRow(blockId: string, focusLang?: string): void {
  const doc = store.get().doc;
  const i = blockIndex(doc, blockId);
  const neighbour = doc.blocks[i - 1] ?? doc.blocks[i + 1];
  setDoc((d) => deleteBlock(d, blockId));
  if (neighbour && focusLang) focusCell(neighbour.id, focusLang, i > 0 ? 'end' : 0);
}

export function mergeRowUp(blockId: string, lang: string): void {
  const r = mergeUp(store.get().doc, blockId);
  if (!r) return;
  setDoc(() => r.doc);
  for (const l of store.get().doc.languages) engine.notifyEdited(r.id, l);
  focusCell(r.id, lang, 'end');
}

export function keep(blockId: string, lang: string): void {
  setDoc((d) => keepVariant(d, blockId, lang));
}

/** Translate into `to` from `from` (or the newest other language), asking before overwriting human text. */
export async function translateCell(blockId: string, to: string, from?: string): Promise<void> {
  const doc = store.get().doc;
  const b = findBlock(doc, blockId);
  if (!b) return;
  const src =
    from ??
    staleness(b, to).against ??
    newestLanguage(b, doc.languages.filter((l) => l !== to));
  if (!src) {
    toast(`Nothing to translate into ${languageName(to)} yet: write something in another language first.`);
    return;
  }
  const tv = b.variants[to];
  if (nonEmpty(tv) && tv.origin !== 'generated') {
    const ok = await ask(
      `Replace your ${tv.origin === 'edited' ? 'edited' : tv.origin === 'mixed' ? 'written (plus machine additions)' : 'written'} ${languageName(to)} text with a new machine translation from ${languageName(src)}?`,
      'Replace',
    );
    if (!ok) return;
  }
  await engine.translateCell(blockId, src, to, { force: true });
}

/** Translate only the text newly added to `from` and append it to `to`. */
export async function appendNew(blockId: string, from: string, to: string): Promise<void> {
  await engine.appendNew(blockId, from, to);
}

export function syncAll(): void {
  engine.syncAll();
}

// ---------- languages / title ----------

export function addLang(tag: string): void {
  setDoc((d) => addLanguage(d, tag));
}

export async function removeLang(tag: string): Promise<void> {
  const doc = store.get().doc;
  if (doc.languages.length <= 1) return;
  const count = doc.blocks.filter((b) => nonEmpty(b.variants[tag])).length;
  if (count > 0) {
    const ok = await ask(`Remove ${languageName(tag)} and its ${count} text block${count === 1 ? '' : 's'} from this document?`, 'Remove');
    if (!ok) return;
  }
  setDoc((d) => removeLanguage(d, tag));
}

export const moveLang = (tag: string, dir: -1 | 1) => setDoc((d) => moveLanguage(d, tag, dir));
export const rename = (title: string) => setDoc((d) => setTitle(d, title));

// ---------- files ----------

async function confirmDiscard(): Promise<boolean> {
  return store.get().dirty ? ask('This document has unsaved changes. Discard them?', 'Discard') : true;
}

export async function newDocument(): Promise<void> {
  if (!(await confirmDiscard())) return;
  engine.cancelAll();
  const langs = store.get().doc.languages;
  store.set((s) => ({ ...s, doc: newDoc(langs), path: null, dirty: false }));
}

export async function openDocument(): Promise<void> {
  if (!(await confirmDiscard())) return;
  try {
    const f = await pickAndReadFile();
    if (!f) return;
    const doc = parse(f.text);
    engine.cancelAll();
    store.set((s) => ({ ...s, doc, path: f.path, dirty: false }));
    toast(`Opened ${f.name}`);
  } catch (e) {
    toast(e instanceof FormatError ? e.message : `Could not open the file: ${String(e)}`, 8000);
  }
}

export async function saveDocument(saveAs = false): Promise<void> {
  const { doc, path } = store.get();
  try {
    const r = await writeFile(serialize(doc), {
      path: saveAs ? null : path,
      suggestedName: safeFileName(doc.title),
      extension: FILE_EXTENSION,
      filterName: 'Simulangue document',
    });
    if (!r.saved) return;
    store.set((s) => ({ ...s, path: r.path ?? s.path, dirty: false }));
    toast(r.path ? `Saved to ${r.path}` : 'Downloaded');
  } catch (e) {
    toast(`Could not save: ${String(e)}`, 8000);
  }
}

export async function exportAs(kind: { lang: string } | 'interleaved'): Promise<void> {
  const { doc } = store.get();
  const base = safeFileName(doc.title);
  const text = kind === 'interleaved' ? exportInterleaved(doc) : exportLanguage(doc, kind.lang);
  const name = kind === 'interleaved' ? `${base} (all languages)` : `${base} (${kind.lang})`;
  try {
    const r = await writeFile(text, { suggestedName: name, extension: 'md', filterName: 'Markdown' });
    if (r.saved) toast(r.path ? `Exported to ${r.path}` : 'Downloaded');
  } catch (e) {
    toast(`Could not export: ${String(e)}`, 8000);
  }
}

// ---------- settings ----------

export function updateSettings(patch: Partial<Settings>): void {
  store.set((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
}

// ---------- persistence ----------

export function boot(): void {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) store.set((s) => ({ ...s, settings: mergeSettings(JSON.parse(raw)) }));
  } catch { /* ignore corrupt settings */ }
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      store.set((s) => ({ ...s, doc: parse(JSON.stringify(d.doc)), path: d.path ?? null, dirty: !!d.dirty }));
    }
  } catch { /* ignore corrupt draft */ }

  let t: ReturnType<typeof setTimeout> | undefined;
  let lastDoc = store.get().doc;
  let lastPath = store.get().path;
  let lastDirty = store.get().dirty;
  let lastSettings = store.get().settings;
  let lastTitle = '';
  store.subscribe((s) => {
    const title = `${s.dirty ? '• ' : ''}${s.doc.title} — Simulangue`;
    if (title !== lastTitle) {
      lastTitle = title;
      void setWindowTitle(title);
    }
    if (s.settings !== lastSettings) {
      lastSettings = s.settings;
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s.settings)); } catch { /* quota */ }
    }
    if (s.doc !== lastDoc || s.path !== lastPath || s.dirty !== lastDirty) {
      lastDoc = s.doc;
      lastPath = s.path;
      lastDirty = s.dirty;
      clearTimeout(t);
      t = setTimeout(() => {
        try {
          const cur = store.get();
          localStorage.setItem(DRAFT_KEY, JSON.stringify({ doc: cur.doc, path: cur.path, dirty: cur.dirty }));
        } catch { /* quota */ }
      }, 400);
    }
  });
}
