import { useEffect, useRef, useState } from 'preact/hooks';
import * as A from '../app/actions';
import { useStore } from '../app/store';
import { makeProvider } from '../core/providers';
import type { ProviderId, Settings } from '../core/settings';

const PROVIDERS: Array<{ id: ProviderId; label: string; hint: string }> = [
  { id: 'ollama', label: 'Ollama (local, offline)', hint: 'Runs models on your own machine. Install Ollama, then `ollama pull <model>`.' },
  { id: 'openai', label: 'OpenAI-compatible server', hint: 'llama.cpp server, LM Studio, vLLM, OpenRouter, OpenAI… anything exposing /chat/completions.' },
  { id: 'deepl', label: 'DeepL (online)', hint: 'Needs a DeepL API key (the free plan works).' },
  { id: 'mock', label: 'Demo (fake translations)', hint: 'Prefixes text with the language tag. For trying the app without a model.' },
];

const selectors = { settings: (s: { settings: Settings }) => s.settings };

export function SettingsDialog() {
  const settings = useStore(selectors.settings);
  const ref = useRef<HTMLDialogElement>(null);
  const [test, setTest] = useState<string>('');

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const set = A.updateSettings;
  const field = (label: string, value: string, onInput: (v: string) => void, type: 'text' | 'password' = 'text', placeholder = '') => (
    <label class="field">
      <span>{label}</span>
      {type === 'password' ? (
        <input type="password" value={value} placeholder={placeholder} onInput={(e) => onInput((e.currentTarget as HTMLInputElement).value)} />
      ) : (
        <input type="text" value={value} placeholder={placeholder} onInput={(e) => onInput((e.currentTarget as HTMLInputElement).value)} />
      )}
    </label>
  );

  const runTest = async () => {
    setTest('Testing…');
    try {
      const r = await makeProvider(settings).translate({ text: 'Good morning, how are you?', from: 'en', to: 'nl' });
      setTest(`OK (${r.engine}): ${r.text}`);
    } catch (e) {
      setTest(`Failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const current = PROVIDERS.find((p) => p.id === settings.provider)!;

  return (
    <dialog ref={ref} class="modal wide" onClose={A.closeDialog} onCancel={A.closeDialog}>
      <h2>Settings</h2>
      <label class="field">
        <span>Translation engine</span>
        <select value={settings.provider} onChange={(e) => set({ provider: (e.currentTarget as HTMLSelectElement).value as ProviderId })}>
          {PROVIDERS.map((p) => <option value={p.id}>{p.label}</option>)}
        </select>
      </label>
      <p class="hint">{current.hint}</p>

      {settings.provider === 'ollama' && (
        <>
          {field('Server address', settings.ollama.baseUrl, (v) => set({ ollama: { ...settings.ollama, baseUrl: v } }))}
          {field('Model', settings.ollama.model, (v) => set({ ollama: { ...settings.ollama, model: v } }), 'text', 'e.g. qwen2.5:7b, gemma3:4b')}
        </>
      )}
      {settings.provider === 'openai' && (
        <>
          {field('Base URL', settings.openai.baseUrl, (v) => set({ openai: { ...settings.openai, baseUrl: v } }))}
          {field('Model', settings.openai.model, (v) => set({ openai: { ...settings.openai, model: v } }))}
          {field('API key (optional for local servers)', settings.openai.apiKey, (v) => set({ openai: { ...settings.openai, apiKey: v } }), 'password')}
        </>
      )}
      {settings.provider === 'deepl' && (
        <>
          {field('API key', settings.deepl.apiKey, (v) => set({ deepl: { ...settings.deepl, apiKey: v } }), 'password')}
          <label class="field">
            <span>Plan</span>
            <select value={settings.deepl.plan} onChange={(e) => set({ deepl: { ...settings.deepl, plan: (e.currentTarget as HTMLSelectElement).value as 'free' | 'pro' } })}>
              <option value="free">Free</option>
              <option value="pro">Pro</option>
            </select>
          </label>
        </>
      )}

      <label class="field">
        <span>Wait after typing before translating (ms)</span>
        <input type="number" min={300} max={10000} step={100} value={settings.debounceMs}
          onInput={(e) => set({ debounceMs: Math.max(300, Number((e.currentTarget as HTMLInputElement).value) || 1500) })} />
      </label>

      <p class="hint">API keys are stored unencrypted in this app's local storage on your computer.</p>
      <div class="test">
        <button onClick={runTest}>Test engine</button>
        <span class="testout">{test}</span>
      </div>
      <div class="buttons">
        <button class="primary" onClick={() => ref.current?.close()}>Done</button>
      </div>
    </dialog>
  );
}
