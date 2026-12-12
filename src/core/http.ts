import { invoke } from '@tauri-apps/api/core';

export interface HttpResult {
  status: number;
  text: string;
}

export const isTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/**
 * POST JSON. Inside the desktop app this goes through the Rust backend (no CORS, no
 * webview restrictions); in a plain browser it falls back to fetch.
 */
export async function httpPost(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  opts: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<HttpResult> {
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const json = JSON.stringify(body);
  const allHeaders = { 'Content-Type': 'application/json', ...headers };
  if (isTauri()) {
    return await invoke<HttpResult>('http_post', { url, headers: allHeaders, body: json, timeoutMs });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  opts.signal?.addEventListener('abort', () => ctrl.abort());
  try {
    const res = await fetch(url, { method: 'POST', headers: allHeaders, body: json, signal: ctrl.signal });
    return { status: res.status, text: await res.text() };
  } finally {
    clearTimeout(timer);
  }
}
