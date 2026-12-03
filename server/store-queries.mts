import { readFileSync } from 'node:fs';

function readSql(path: string): string {
  return readFileSync(new URL(`./sql/${path}.sql`, import.meta.url), 'utf8');
}

// Rendering the shared projection into each statement keeps its scan visible in query plans.
const learningLinks = readSql('fragments/learning-links').trim();

function readQuery(name: string): string {
  return readSql(name).replaceAll('/* fragment:learning-links */', learningLinks);
}

export const sql = {
  archive: readQuery('archive-learning'),
  authenticate: readQuery('authenticate-machine'),
  create: readQuery('create-learning'),
  get: readQuery('get-learning'),
  history: readQuery('learning-history'),
  link: readQuery('insert-link'),
  migrate: readQuery('migrate'),
  pendingEmbeddings: readQuery('pending-embeddings'),
  provision: readQuery('provision-machine'),
  putEmbedding: readQuery('put-embedding'),
  search: readQuery('search-learnings'),
  update: readQuery('update-learning'),
};
