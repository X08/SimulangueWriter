# Simulangue Writer

A desktop writing app for people who think in more than one language. Each paragraph is a
row; each language is a column. Write in any cell: the other columns are filled in by a
translation engine (a local model through Ollama, any OpenAI-compatible server, or DeepL).

What makes it more than copy-paste:

- **No fixed source language.** Write Dutch in one paragraph and English in the next.
- **It never silently overwrites your words.** Every cell remembers where its text came from
  (written by you / machine / machine then edited by you). Machine text is refreshed
  automatically when its source changes. Text you wrote or edited is never replaced
  automatically. If the other language only gained text at the end of a paragraph, just that
  new text is translated and appended to yours (marked "yours + machine additions");
  for any other change the cell is flagged **out of date** with *Regenerate* and *Keep*.
- **Context-aware.** The three preceding paragraph pairs are sent along so terminology and
  register stay consistent (LLM engines and DeepL).
- **Plain-text file format** (`.simul`, JSON) that diffs well in git. See `docs/FORMAT.md`.

## Run it

Requirements: Node 20+ with npm, Rust (rustup), and Tauri's Linux libraries.

Fedora:

```sh
sudo dnf install nodejs npm webkit2gtk4.1-devel openssl-devel curl wget file \
  libappindicator-gtk3-devel librsvg2-devel libxdo-devel
sudo dnf group install "c-development"
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

Then:

```sh
npm install
npm run app          # desktop app in dev mode (first build takes a few minutes)
npm run app:build    # installable bundle (rpm/deb/AppImage) in src-tauri/target/release/bundle
```

Without Rust you can still try the interface in a browser: `npm run dev`, open
http://localhost:1420. In the browser, files are downloaded/uploaded instead of saved in place,
and Ollama needs `OLLAMA_ORIGINS=*` set because of CORS.

## First translation

1. **Settings → Translation engine.** Start with *Demo* to see how it behaves, or
   - *Ollama*: `ollama pull qwen2.5:7b` (or any model you like), keep the defaults, press **Test engine**.
   - *DeepL*: paste an API key.
2. Type in either column. After a short pause the other column fills in.

## Keys

| Key | Action |
|---|---|
| Enter | Split the paragraph at the cursor (new block below, all languages stay aligned) |
| Shift+Enter | Line break inside a paragraph |
| Paste text with blank lines | Becomes one block per paragraph |
| Backspace in an empty row | Delete the row |
| Alt+Backspace at the start of a cell | Merge the block into the one above |
| ↑ / ↓ at the edge of a cell | Move to the previous/next block, same language |
| Alt+← / Alt+→ | Jump to the neighbouring language, same block |
| Ctrl+S / Ctrl+Shift+S / Ctrl+O / Ctrl+N | Save / Save as / Open / New |

Your work is also kept as a draft in the app's local storage, so closing the window does not lose it.

## Layout

```
src/core/      document model, staleness rules, file format, providers, sync engine (pure TypeScript, tested)
src/app/       state, actions, file dialogs
src/ui/        Preact components and styles
src-tauri/     Rust shell: http_post, read/write file, dialogs
tests/         npm test
docs/FORMAT.md file format specification
```

`npm test` runs the TypeScript tests; `cargo test` inside `src-tauri` runs the Rust ones.
