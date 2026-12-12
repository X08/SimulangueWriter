export interface ContextPair {
  /** Earlier paragraph in the source language. */
  src: string;
  /** Its counterpart in the target language. */
  tgt: string;
}

export interface TranslateRequest {
  text: string;
  /** BCP-47 tags. */
  from: string;
  to: string;
  /** A few preceding paragraph pairs, for consistent terminology and register. */
  context?: ContextPair[];
  signal?: AbortSignal;
}

export interface TranslateResult {
  text: string;
  /** Short label stored in the file, e.g. "ollama:qwen2.5:7b". */
  engine: string;
}

export interface Provider {
  id: string;
  translate(req: TranslateRequest): Promise<TranslateResult>;
}

export class ProviderError extends Error {}
