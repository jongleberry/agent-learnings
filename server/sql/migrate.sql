-- Serialize concurrent initializers before checking whether objects exist.
SELECT pg_advisory_xact_lock(1634493804, 1);

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS learning_machines (
  name text CONSTRAINT learning_machines_pkey PRIMARY KEY,
  token_hash bytea NOT NULL CONSTRAINT learning_machines_token_hash_key UNIQUE,
  CONSTRAINT learning_machines_name_check CHECK (name <> '')
);

CREATE TABLE IF NOT EXISTS learnings (
  id uuid DEFAULT uuidv7() CONSTRAINT learnings_pkey PRIMARY KEY,
  repository text NOT NULL,
  paths text[] NOT NULL,
  title text NOT NULL,
  markdown text NOT NULL,
  source jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  archived boolean NOT NULL DEFAULT false,
  note text,
  machine text NOT NULL,
  embedding vector(1536),
  search_document tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('pg_catalog.english', title), 'A') ||
    setweight(to_tsvector('pg_catalog.english', markdown), 'B')
  ) STORED,
  CONSTRAINT learnings_embedding_nonzero CHECK (vector_norm(embedding) > 0)
);

CREATE TABLE IF NOT EXISTS learning_revisions (
  id uuid NOT NULL CONSTRAINT learning_revisions_learning_fkey
    REFERENCES learnings (id) ON DELETE CASCADE,
  version integer NOT NULL,
  snapshot jsonb NOT NULL,
  CONSTRAINT learning_revisions_pkey PRIMARY KEY (id, version)
);

COMMENT ON TABLE learning_revisions IS
  'Store.history reads all revisions for the lifetime of a learning.';

CREATE TABLE IF NOT EXISTS learning_links (
  id uuid DEFAULT uuidv7() CONSTRAINT learning_links_pkey PRIMARY KEY,
  from_id uuid NOT NULL CONSTRAINT learning_links_from_fkey
    REFERENCES learnings (id) ON DELETE CASCADE,
  to_id uuid NOT NULL CONSTRAINT learning_links_to_fkey
    REFERENCES learnings (id) ON DELETE CASCADE,
  reason text NOT NULL,
  source jsonb NOT NULL,
  machine text NOT NULL,
  CONSTRAINT learning_links_distinct_endpoints CHECK (from_id <> to_id),
  CONSTRAINT learning_links_endpoints_key UNIQUE (from_id, to_id)
);

CREATE INDEX IF NOT EXISTS learning_links_to_idx ON learning_links (to_id);

CREATE OR REPLACE FUNCTION learning_links_json(learning_id uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', link.id, 'fromId', link.from_id, 'toId', link.to_id,
    'reason', link.reason, 'source', link.source, 'machine', link.machine
  ) ORDER BY link.id), '[]'::jsonb)
  FROM learning_links AS link
  WHERE link.from_id = learning_id OR link.to_id = learning_id
$$;

COMMENT ON FUNCTION learning_links_json(uuid) IS
  'The one projection of a learning''s links that every read query returns.';
CREATE INDEX IF NOT EXISTS learnings_active_repository_idx ON learnings (repository)
  WHERE NOT archived;
CREATE INDEX IF NOT EXISTS learnings_active_text_idx ON learnings USING gin (search_document)
  WHERE NOT archived;
CREATE INDEX IF NOT EXISTS learnings_pending_embedding_idx ON learnings (id)
  WHERE NOT archived AND embedding IS NULL;
