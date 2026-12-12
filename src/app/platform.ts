import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '../core/http';

export interface OpenedFile {
  path: string | null;
  name: string;
  text: string;
}

const FILTER_SIMUL = [{ name: 'Simulangue document', extensions: ['simul'] }];

/** Show an "open" dialog and read the chosen file. Returns null if cancelled. */
export async function pickAndReadFile(): Promise<OpenedFile | null> {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ multiple: false, directory: false, filters: FILTER_SIMUL });
    if (!path || Array.isArray(path)) return null;
    const text = await invoke<string>('read_text_file', { path });
    return { path, name: path.split(/[\\/]/).pop() ?? path, text };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.simul,application/json';
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { path: null, name: f.name, text: await f.text() } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/**
 * Write text to disk. In the desktop app, `path` (if given) is overwritten, otherwise a
 * "save as" dialog is shown. In a browser it downloads a file. Returns the path written,
 * or null if cancelled / downloaded.
 */
export async function writeFile(
  text: string,
  opts: { path?: string | null; suggestedName: string; extension: string; filterName: string },
): Promise<{ saved: boolean; path: string | null }> {
  if (isTauri()) {
    let path = opts.path ?? null;
    if (!path) {
      const { save } = await import('@tauri-apps/plugin-dialog');
      path = await save({
        defaultPath: `${opts.suggestedName}.${opts.extension}`,
        filters: [{ name: opts.filterName, extensions: [opts.extension] }],
      });
      if (!path) return { saved: false, path: null };
    }
    await invoke('write_text_file', { path, contents: text });
    return { saved: true, path };
  }
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${opts.suggestedName}.${opts.extension}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return { saved: true, path: null };
}

export async function setWindowTitle(title: string): Promise<void> {
  document.title = title;
  if (!isTauri()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setTitle(title);
  } catch {
    /* cosmetic only */
  }
}
