import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  archiveSchema,
  learningInputSchema,
  linkSchema,
  searchSchema,
  updateSchema,
} from '../shared/contracts.mjs';

const execFileAsync = promisify(execFile);

export async function changedPaths(cwd = process.cwd(), base?: string): Promise<string[]> {
  const options = { cwd, maxBuffer: 16 * 1024 * 1024, timeout: 10_000 };
  const revision =
    base === undefined
      ? 'HEAD'
      : `${(await execFileAsync('git', ['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`], options)).stdout.trim()}...HEAD`;
  const { stdout } = await execFileAsync(
    'git',
    ['diff', '--name-status', '-z', '--find-renames', revision, '--'],
    options,
  );
  const fields = stdout.split('\0');
  const paths = new Set<string>();
  for (let i = 0; i < fields.length && fields[i];) {
    const status = fields[i++]!;
    paths.add(fields[i++]!);
    if (status.startsWith('R')) paths.add(fields[i++]!);
  }
  return [...paths];
}

async function request(
  method: string,
  path: string,
  body?: unknown,
  env: NodeJS.ProcessEnv = process.env,
): Promise<unknown> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (env.AGENT_LEARNINGS_TOKEN) headers.authorization = `Bearer ${env.AGENT_LEARNINGS_TOKEN}`;
  const base = (env.AGENT_LEARNINGS_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    signal: AbortSignal.timeout(30_000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'error',
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`API request failed (${response.status}): ${text}`);
  return text ? (JSON.parse(text) as unknown) : null;
}

export async function operate(
  operation: string,
  id: string | undefined,
  input: unknown,
  env?: NodeJS.ProcessEnv,
): Promise<unknown> {
  if (operation === 'add')
    return request('POST', '/v1/learnings', learningInputSchema.parse(input), env);
  if (operation === 'search') return request('POST', '/v1/search', searchSchema.parse(input), env);
  if (!id) throw new Error(`${operation} requires an id`);
  const path = `/v1/learnings/${encodeURIComponent(id)}`;
  switch (operation) {
    case 'get':
      return request('GET', path, undefined, env);
    case 'history':
      return request('GET', `${path}/history`, undefined, env);
    case 'update':
      return request('PATCH', path, updateSchema.parse(input), env);
    case 'archive':
      return request('POST', `${path}/archive`, archiveSchema.parse(input), env);
    case 'link':
      return request('POST', `${path}/links`, linkSchema.parse(input), env);
    default:
      throw new Error(`Unknown operation: ${operation}`);
  }
}
