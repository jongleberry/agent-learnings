import { HTTPException } from 'hono/http-exception';
import type { SearchInput } from '../shared/search-contract.mjs';
import type { Learning, LearningSummary, Ranking, SearchResponse } from '../shared/responses.mjs';
import { tryEmbed } from './embeddings.mjs';
import type { Embed } from './embeddings.mjs';
import { decodeCursor, encodeCursor } from './search-cursor.mjs';
import { plainWords } from './search-words.mjs';
import type { Store } from './store.mjs';

/**
 * Runs one page of a search. A semantic query that cannot be embedded drops meaning from the
 * ranking, which the response reports. A later page keeps the ranking of the first so the order
 * does not shift between pages; if that ranking used meaning and the query cannot be embedded
 * now, the page cannot continue (503).
 */
export async function searchPage(
  store: Pick<Store, 'search'>,
  embed: Embed | undefined,
  input: SearchInput,
): Promise<SearchResponse> {
  const cursor = input.cursor === undefined ? undefined : decodeCursor(input, input.cursor);
  const wantsSemantic =
    input.semanticSearch !== undefined && (cursor?.ranking.includes('semantic') ?? true);
  const query = wantsSemantic ? await tryEmbed(embed, input.semanticSearch!) : undefined;
  if (wantsSemantic && !query && cursor)
    throw new HTTPException(503, {
      message: 'Semantic search is unavailable, so this page cannot continue; search again',
    });
  const ranking: Ranking = [
    ...(input.textSearch === undefined || input.order === 'leastUsed' ? [] : ['text' as const]),
    ...(query ? ['semantic' as const] : []),
  ];
  const page = await store.search(input, query, cursor?.position);
  return {
    results: page.results,
    nextCursor: page.next && encodeCursor(input, ranking, page.next),
    ranking,
  };
}

/**
 * Active learnings whose text shares every word of a new learning's title. Suggestions are
 * keyword-only: a create never waits on an embedding, because the worker embeds the saved version
 * asynchronously and a search query is the only synchronous embedding call.
 */
export async function similarLearnings(
  store: Pick<Store, 'search'>,
  learning: Learning,
): Promise<LearningSummary[]> {
  const words = plainWords(learning.title);
  if (!words) return [];
  const page = await store.search({
    repository: learning.repository,
    textSearch: words,
    branches: learning.branch === null ? [null] : [null, learning.branch],
    excludeIds: [learning.id],
    limit: 5,
  });
  return page.results;
}
