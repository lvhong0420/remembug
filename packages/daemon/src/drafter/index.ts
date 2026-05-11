/**
 * Drafting orchestrator: scrubbed transcript → YAML draft → parsed Draft.
 *
 * Refuses to call the LLM if the scrubber tripwire fires. Refuses to
 * trust the LLM output if the response is a `REFUSE:...` sentinel or
 * fails schema validation.
 */
import { parse as parseYaml } from 'yaml';
import { DraftSchema, type Draft } from '@remembug/shared';
import { looksLikeSecretLeak } from '../scrubber/index.js';
import { buildUserPrompt, DRAFTER_SYSTEM_PROMPT } from './prompt.js';
import type { LLMProvider } from './providers/types.js';

export type DraftOutcome =
  | { kind: 'drafted'; draft: Draft }
  | { kind: 'refused'; reason: 'secrets' | 'unresolved' | 'insufficient' | 'invalid_yaml' }
  | { kind: 'error'; error: Error };

export interface DraftRequest {
  scrubbedTranscript: string;
  stackHints: string[];
  triggerSummary?: string;
}

export interface DrafterOptions {
  provider: LLMProvider;
}

export class Drafter {
  constructor(private readonly opts: DrafterOptions) {}

  async draft(request: DraftRequest): Promise<DraftOutcome> {
    if (looksLikeSecretLeak(request.scrubbedTranscript)) {
      return { kind: 'refused', reason: 'secrets' };
    }

    const userPrompt = buildUserPrompt(request);
    let response;
    try {
      response = await this.opts.provider.complete({
        systemPrompt: DRAFTER_SYSTEM_PROMPT,
        userPrompt,
        temperature: 0.2,
      });
    } catch (e) {
      return { kind: 'error', error: e instanceof Error ? e : new Error(String(e)) };
    }

    const text = response.text.trim();
    const refusal = text.match(/^REFUSE:(secrets|unresolved|insufficient)\b/);
    if (refusal) {
      return { kind: 'refused', reason: refusal[1] as 'secrets' | 'unresolved' | 'insufficient' };
    }

    const yamlBody = extractYamlBlock(text);
    if (!yamlBody) {
      return { kind: 'refused', reason: 'invalid_yaml' };
    }

    let parsed: unknown;
    try {
      parsed = parseYaml(yamlBody);
    } catch {
      return { kind: 'refused', reason: 'invalid_yaml' };
    }

    const result = DraftSchema.safeParse(parsed);
    if (!result.success) {
      return { kind: 'refused', reason: 'invalid_yaml' };
    }
    return { kind: 'drafted', draft: result.data };
  }
}

/** Extract the YAML body from a ```yaml ... ``` fence. Returns null on miss. */
export function extractYamlBlock(text: string): string | null {
  const fence = text.match(/```(?:yaml|yml)?\s*\n([\s\S]*?)```/i);
  if (fence) return fence[1]!.trim();
  // Fallback: maybe the model emitted bare YAML.
  if (/^[a-zA-Z_][a-zA-Z0-9_]*\s*:/.test(text)) return text;
  return null;
}

export * from './providers/types.js';
export { AnthropicProvider } from './providers/anthropic.js';
export { DRAFTER_SYSTEM_PROMPT, buildUserPrompt } from './prompt.js';

/** Flatten a structured Draft into the two markdown bodies stored on Entry. */
export function flattenDraft(draft: Draft): { problem_body: string; solution_body: string } {
  const problem_body = [
    `**Symptom**`,
    '',
    draft.problem.symptom,
    '',
    `**Reproduction**`,
    '',
    draft.problem.reproduction,
    '',
    `**Root cause**`,
    '',
    draft.root_cause,
  ].join('\n');

  const solution_body = [
    draft.solution,
    '',
    `**Verification**`,
    '',
    draft.verification,
    '',
    `*Draft confidence: ${draft.confidence.toFixed(2)}*`,
  ].join('\n');

  return { problem_body, solution_body };
}
