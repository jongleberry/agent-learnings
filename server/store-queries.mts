import { readdirSync, readFileSync } from 'node:fs';

function readSql(path: string): string {
  return readFileSync(new URL(`./sql/${path}.sql`, import.meta.url), 'utf8');
}

// Rendering the shared projection into each statement keeps its scan visible in query plans.
const learningLinks = readSql('fragments/learning-links').trim();
const learningUsage = readSql('fragments/learning-usage').trim();
const linkSummaries = readSql('fragments/link-summaries').trim();

function readQuery(name: string): string {
  return readSql(name)
    .replaceAll('/* fragment:learning-links */', learningLinks)
    .replaceAll('/* fragment:learning-usage */', learningUsage)
    .replaceAll('/* fragment:link-summaries */', linkSummaries);
}

const migrationsDirectory = new URL('./sql/migrations/', import.meta.url);

export interface Migration {
  name: string;
  sql: string;
}

/** Numbered migration files in the order they apply. */
export function readMigrations(): Migration[] {
  return readdirSync(migrationsDirectory)
    .filter((file) => file.endsWith('.sql'))
    .toSorted()
    .map((file) => ({
      name: file.slice(0, -'.sql'.length),
      sql: readFileSync(new URL(file, migrationsDirectory), 'utf8'),
    }));
}

export const sql = {
  archive: readQuery('archive-learning'),
  authenticate: readQuery('authenticate-machine'),
  create: readQuery('create-learning'),
  get: readQuery('get-learning'),
  history: readQuery('learning-history'),
  link: readQuery('insert-link'),
  overview: readQuery('overview'),
  provision: readQuery('provision-machine'),
  recordUsage: readQuery('record-usage'),
  search: readQuery('search-learnings'),
  stalePaths: readQuery('stale-paths'),
  update: readQuery('update-learning'),
};

export const embeddingSql = {
  getQueryEmbedding: readQuery('get-query-embedding'),
  inputs: readQuery('embedding-inputs'),
  putEmbeddings: readQuery('put-embeddings'),
  putQueryEmbedding: readQuery('put-query-embedding'),
  reject: readQuery('reject-embeddings'),
  sweep: readQuery('sweep-embeddings'),
};

/** The SQL parameters of a branches filter: whether the default branch matches, and the names. */
export function branchFilter(branches: '*' | (string | null)[]): [boolean, string[] | null] {
  return [
    branches !== '*' && branches.includes(null),
    branches === '*' ? null : branches.filter((branch) => branch !== null),
  ];
}
