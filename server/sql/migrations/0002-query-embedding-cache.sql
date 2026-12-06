CREATE TABLE query_embeddings (
  model text NOT NULL,
  content_hash text NOT NULL,
  embedding vector(1536) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT query_embeddings_pkey PRIMARY KEY (model, content_hash)
);

COMMENT ON TABLE query_embeddings IS
  'Cache of search query vectors so a repeated semanticSearch makes no provider call. Keyed by the model and the SHA-256 hex of the exact query text; the text itself is never stored. Rows are kept forever.';
