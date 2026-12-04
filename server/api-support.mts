import { HTTPException } from 'hono/http-exception';
import type { Context } from 'hono';
import type { z } from 'zod';
import type { Learning } from '../shared/contracts.mjs';

export type ApiEnv = { Variables: { machine: string } };

export async function parseBody<T>(context: Context<ApiEnv>, schema: z.ZodType<T>): Promise<T> {
  if (
    context.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  ) {
    throw new HTTPException(415, { message: 'Expected application/json' });
  }
  let value: unknown;
  try {
    value = await context.req.json<unknown>();
  } catch (cause) {
    throw new HTTPException(400, { message: 'Invalid JSON', cause });
  }
  return schema.parse(value);
}

export function requireLearning(learning: Learning | null): Learning {
  if (learning === null) throw new HTTPException(404, { message: 'Learning not found' });
  return learning;
}
