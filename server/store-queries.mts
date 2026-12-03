import { readFileSync } from 'node:fs';

function readQuery(name: string): string {
  return readFileSync(new URL(`./sql/${name}.sql`, import.meta.url), 'utf8');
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
