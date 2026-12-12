# Simulangue file format (`.simul`), version 1

A `.simul` file is UTF-8 JSON. One document holds one text in several languages, stored as
a list of **blocks** (paragraphs). Each block holds one **variant** per language.

```json
{
  "format": "simulangue",
  "version": 1,
  "title": "Mijn tekst",
  "languages": ["nl", "en"],
  "blocks": [
    {
      "id": "b_3f9c1a7e2b40",
      "seq": 3,
      "variants": {
        "nl": { "text": "Dit is de eerste alinea.", "origin": "authored", "rev": 3, "ack": 3 },
        "en": { "text": "This is the first paragraph.", "origin": "generated",
                "rev": 3, "ack": 3, "from": "nl", "engine": "ollama:qwen2.5:7b",
                "at": "2026-12-12T14:03:11.000Z" }
      }
    }
  ]
}
```

## Fields

| Field | Meaning |
|---|---|
| `languages` | BCP-47 tags in column order. Any tag is allowed. |
| `blocks[].id` | Stable id; lets tools and diffs follow a paragraph across edits. |
| `blocks[].seq` | Highest clock value used in this block (a per-block counter). |
| `variants[lang].text` | The text. Empty string = not written yet. |
| `origin` | `authored` (typed by a human), `generated` (machine translation), `edited` (machine translation later changed by a human), `mixed` (human text with machine-translated additions appended). |
| `rev` | Clock value of the human edit this text descends from. A generated variant copies the `rev` of its source. |
| `ack` | Newest `rev` (in any language) this variant is known to be reconciled with. |
| `from`, `engine`, `at` | Provenance of generated text. Kept after human edits as history. |
| `anchor`, `anchorRev` | Optional. Present only while other languages are out of date: the text this variant had (and its `rev`) when they last matched it. Lets a tool see that text was only *appended* and translate just the addition. Drop when all others are back in step. |

## Staleness

A variant is **stale** when it has text and some other variant with text has `rev > ack`.
Nothing is stored for this; it is computed. Consequences:

- Editing a variant sets its own `rev` and `ack` to a new clock value, so every *other*
  variant becomes stale until it is regenerated or the user presses "Keep" (which raises its `ack`).
- Generating a translation stores `rev = ack = source.rev`, so it is in sync with its source.
- Variants with empty text are ignored on both sides.

## Appending

If variant A only gained text at its end since variant B matched it (`A.text` starts with `A.anchor`,
and B has no changes of its own newer than `A.anchorRev`), a tool may translate just the added text
and append it to B. B then becomes `mixed`, with `rev = ack = A.rev`. Any other kind of change
(rewrite, insertion in the middle) is never merged automatically.

## Rules for readers and writers

- Ignore unknown fields; preserve them if you rewrite the file.
- Refuse `version` greater than you understand.
- Never overwrite a variant whose `origin` is `authored` or `edited` without asking the user.
- A language that appears in a block but not in `languages` should be added to `languages` on load.

## Not in v1 (deliberately)

Sentence-level alignment, per-language style/glossary settings, comments, images.
New optional fields can be added without bumping `version`; a breaking change bumps it.
