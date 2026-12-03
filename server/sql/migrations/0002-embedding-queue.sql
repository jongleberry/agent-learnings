-- Embeddings are produced by a queue worker, which records what produced them.
-- The service has not launched, so embeddings made before this migration are dropped and rebuilt.
UPDATE learnings SET embedding = NULL WHERE embedding IS NOT NULL;

ALTER TABLE learnings
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN embedding_model text,
  ADD COLUMN embedding_input_hash bytea,
  ADD COLUMN embedded_at timestamptz,
  ADD CONSTRAINT learnings_embedding_provenance CHECK (
    (embedding IS NULL) = (embedding_model IS NULL)
    AND (embedding IS NULL) = (embedding_input_hash IS NULL)
    AND (embedding IS NULL) = (embedded_at IS NULL)
  );

COMMENT ON COLUMN learnings.created_at IS 'When the first version was saved.';
COMMENT ON COLUMN learnings.updated_at IS 'When the current version was saved; the update and archive queries set it.';
COMMENT ON COLUMN learnings.embedding_model IS
  'The model that produced embedding; the embedding sweep re-embeds rows made by another model.';
COMMENT ON COLUMN learnings.embedding_input_hash IS
  'learning_content_hash of the title and Markdown that were embedded; the sweep re-embeds rows whose content no longer hashes to it.';
COMMENT ON COLUMN learnings.embedded_at IS 'When embedding was written.';

ALTER TABLE learning_revisions ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
COMMENT ON COLUMN learning_revisions.created_at IS 'When this version was saved.';

-- The one definition of the text that is embedded: title, newline, Markdown.
CREATE FUNCTION learning_content_hash(title text, markdown text) RETURNS bytea
LANGUAGE sql STABLE AS $$
  SELECT sha256(convert_to(title || E'\n' || markdown, 'UTF8'))
$$;

COMMENT ON FUNCTION learning_content_hash(text, text) IS
  'SHA-256 of the embedded text. put-embeddings.sql stores it and sweep-embeddings.sql compares against it.';

-- The sweep walks active learnings by id, so it no longer needs the partial index of missing embeddings.
DROP INDEX learnings_pending_embedding_idx;
CREATE INDEX learnings_active_id_idx ON learnings (id) WHERE NOT archived;

CREATE TABLE embedding_batches (
  id uuid DEFAULT uuidv7() CONSTRAINT embedding_batches_pkey PRIMARY KEY,
  provider_batch_id text CONSTRAINT embedding_batches_provider_batch_id_key UNIQUE,
  model text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CONSTRAINT embedding_batches_status_check
    CHECK (status IN ('pending', 'submitted', 'completed', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  checked_at timestamptz,
  resolved_at timestamptz,
  CONSTRAINT embedding_batches_provider_check
    CHECK (status NOT IN ('submitted', 'completed') OR provider_batch_id IS NOT NULL)
);

COMMENT ON TABLE embedding_batches IS
  'Provider Batch API submissions. The batch poller job reads submitted rows to collect results and the sweep reads pending rows to resubmit them; resolved rows are kept 30 days for spend audits, then pruned by that poller.';
COMMENT ON COLUMN embedding_batches.status IS
  'pending: rows are reserved and no provider batch exists yet. submitted: the provider batch id is stored. completed and failed are final.';
COMMENT ON COLUMN embedding_batches.checked_at IS 'Last poll; the poller reads the least recently checked batches first so a slow batch cannot starve the rest.';

CREATE INDEX embedding_batches_pending_idx ON embedding_batches (created_at) WHERE status = 'pending';
CREATE INDEX embedding_batches_submitted_idx ON embedding_batches (checked_at NULLS FIRST, id)
  WHERE status = 'submitted';
CREATE INDEX embedding_batches_resolved_idx ON embedding_batches (resolved_at)
  WHERE status IN ('completed', 'failed');

CREATE TABLE embedding_batch_items (
  batch_id uuid NOT NULL CONSTRAINT embedding_batch_items_batch_fkey
    REFERENCES embedding_batches (id) ON DELETE CASCADE,
  learning_id uuid NOT NULL CONSTRAINT embedding_batch_items_learning_fkey
    REFERENCES learnings (id) ON DELETE CASCADE,
  version integer NOT NULL,
  CONSTRAINT embedding_batch_items_pkey PRIMARY KEY (batch_id, learning_id)
);

COMMENT ON TABLE embedding_batch_items IS
  'The learning versions an unresolved batch will embed. sweep-embeddings.sql skips them so a 24 hour batch is not submitted twice; resolving the batch deletes them.';

CREATE INDEX embedding_batch_items_learning_idx ON embedding_batch_items (learning_id, version);
