/**
 * `remembug.search` MCP tool.
 *
 * Combines FTS5 (keyword BM25) and sqlite-vec (cosine vector) into a
 * single ranked list via {@link rank}. Vector search degrades to
 * keyword-only when the sqlite-vec extension isn't available, so the
 * tool always returns *something* even on minimal installs.
 */
import { z } from 'zod';
import type { Entry } from '@remembug/shared';
import type { EmbeddingProvider } from '../../embeddings/index.js';
import type { Store } from '../../store/index.js';
import { rank, type RankedResult } from '../ranker.js';

export const SearchInputSchema = z.object({
  query: z.string().min(1),
  project_path: z.string().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export type SearchInput = z.infer<typeof SearchInputSchema>;

export interface SearchDeps {
  store: Store;
  embedder: EmbeddingProvider;
}

export async function searchTool(input: SearchInput, deps: SearchDeps): Promise<RankedResult[]> {
  const limit = input.limit ?? 10;

  const keyword = deps.store.ftsSearch(input.query, limit * 2);
  let vector: Awaited<ReturnType<typeof deps.store.vectorSearch>> = [];
  if (deps.store.hasVectorSupport) {
    const embedding = await deps.embedder.embed(input.query);
    vector = deps.store.vectorSearch(embedding, limit * 2);
  }

  const ids = new Set<string>();
  for (const k of keyword) ids.add(k.entry_id);
  for (const v of vector) ids.add(v.entry_id);

  const entries = new Map<string, Entry>();
  for (const id of ids) {
    const e = deps.store.getEntry(id);
    if (e && e.status === 'published') entries.set(id, e);
  }

  const projectStack = input.project_path
    ? deps.store.projectStackTokensFor(input.project_path)
    : undefined;

  return rank({
    keyword,
    vector,
    entries,
    projectStack,
    limit,
  });
}
