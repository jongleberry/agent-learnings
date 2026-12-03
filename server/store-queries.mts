import { readdirSync, readFileSync } from 'node:fs';

function readSql(path: string): string {
  return readFileSync(new URL(`./sql/${path}.sql`, import.meta.url), 'utf8');
}

// Rendering the shared projection into each statement keeps its scan visible in query plans.
const learningLinks = readSql('fragments/learning-links').trim();
const learningUsage = readSql('fragments/learning-usage').trim();

function readQuery(name: string): string {
  return readSql(name)
    .replaceAll('/* fragment:learning-links */', learningLinks)
    .replaceAll('/* fragment:learning-usage */', learningUsage);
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
  provision: readQuery('provision-machine'),
  recordUsage: readQuery('record-usage'),
  search: readQuery('search-learnings'),
  update: readQuery('update-learning'),
};

export const embeddingSql = {
  batch: readQuery('embedding-batch'),
  batchInputs: readQuery('embedding-batch-inputs'),
  due: readQuery('due-embedding-batches'),
  inputs: readQuery('embedding-inputs'),
  prune: readQuery('prune-embedding-batches'),
  putEmbeddings: readQuery('put-embeddings'),
  reject: readQuery('reject-embeddings'),
  reservations: readQuery('embedding-batch-reservations'),
  reserve: readQuery('reserve-embedding-batch'),
  resolve: readQuery('resolve-embedding-batch'),
  submit: readQuery('submit-embedding-batch'),
  sweep: readQuery('sweep-embeddings'),
  touch: readQuery('touch-embedding-batch'),
  unsubmitted: readQuery('unsubmitted-embedding-batches'),
};
