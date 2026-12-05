import { createHash } from 'node:crypto';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { SearchInput } from '../shared/search-contract.mjs';
import type { Ranking } from '../shared/responses.mjs';

/** Where a page ended, in the search's sort order: score, specificity, time key, id. */
export interface CursorPosition {
  score: number;
  specificity: number;
  timeKey: string;
  id: string;
}

const payloadSchema = z.strictObject({
  f: z.string(),
  r: z.array(z.enum(['text', 'semantic'])),
  s: z.number(),
  p: z.int(),
  t: z.string().regex(/^-?\d+(?:\.\d+)?$/),
  i: z.uuid(),
});

/** Identifies a search's filters, so a cursor cannot continue a different search. Counting is not a filter. */
function fingerprint({
  cursor: _cursor,
  limit: _limit,
  countUsage: _countUsage,
  ...filters
}: SearchInput): string {
  return createHash('sha256').update(JSON.stringify(filters)).digest('base64url').slice(0, 22);
}

export function encodeCursor(input: SearchInput, ranking: Ranking, at: CursorPosition): string {
  const payload: z.input<typeof payloadSchema> = {
    f: fingerprint(input),
    r: ranking,
    s: at.score,
    p: at.specificity,
    t: at.timeKey,
    i: at.id,
  };
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

/**
 * Reads a cursor this search issued, with the ranking its pages used: a later page keeps that
 * ranking so the order does not change between pages. A cursor from other filters is a 400.
 */
export function decodeCursor(
  input: SearchInput,
  cursor: string,
): { position: CursorPosition; ranking: Ranking } {
  let payload: z.output<typeof payloadSchema>;
  try {
    payload = payloadSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch (cause) {
    throw new HTTPException(400, { message: 'Invalid cursor', cause });
  }
  if (payload.f !== fingerprint(input))
    throw new HTTPException(400, { message: 'The cursor belongs to a search with other filters' });
  return {
    position: { score: payload.s, specificity: payload.p, timeKey: payload.t, id: payload.i },
    ranking: payload.r,
  };
}
