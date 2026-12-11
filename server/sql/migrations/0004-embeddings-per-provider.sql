-- One set of embedding columns per provider, so switching EMBEDDING_PROVIDER backfills the other
-- provider's set while search keeps the current one, and switching back finds its vectors still
-- there. Every vector stored before this migration came from OpenAI, the only provider until now.
ALTER TABLE learnings RENAME COLUMN embedding TO openai_embedding;
ALTER TABLE learnings RENAME COLUMN embedding_model TO openai_embedding_model;
ALTER TABLE learnings RENAME COLUMN embedding_input_hash TO openai_embedding_input_hash;
ALTER TABLE learnings RENAME COLUMN embedded_at TO openai_embedded_at;
ALTER TABLE learnings
  RENAME CONSTRAINT learnings_embedding_nonzero TO learnings_openai_embedding_nonzero;
ALTER TABLE learnings
  RENAME CONSTRAINT learnings_embedding_provenance TO learnings_openai_embedding_provenance;

ALTER TABLE learnings
  ADD COLUMN gemini_embedding vector(1536),
  ADD COLUMN gemini_embedding_model text,
  ADD COLUMN gemini_embedding_input_hash bytea,
  ADD COLUMN gemini_embedded_at timestamptz,
  ADD CONSTRAINT learnings_gemini_embedding_nonzero CHECK (vector_norm(gemini_embedding) > 0),
  ADD CONSTRAINT learnings_gemini_embedding_provenance CHECK (
    (gemini_embedding IS NULL) = (gemini_embedding_model IS NULL)
    AND (gemini_embedding IS NULL) = (gemini_embedding_input_hash IS NULL)
    AND (gemini_embedding IS NULL) = (gemini_embedded_at IS NULL)
  );

COMMENT ON COLUMN learnings.openai_embedding IS
  'The OpenAI vector of the learning text. Search compares a query only with the set whose model made it.';
COMMENT ON COLUMN learnings.openai_embedding_model IS
  'The OpenAI model that produced openai_embedding; the sweep re-embeds rows made by another model.';
COMMENT ON COLUMN learnings.openai_embedding_input_hash IS
  'learning_content_hash of the text behind openai_embedding; the sweep re-embeds rows whose content no longer hashes to it.';
COMMENT ON COLUMN learnings.openai_embedded_at IS 'When openai_embedding was written.';
COMMENT ON COLUMN learnings.gemini_embedding IS
  'The Gemini vector of the learning text. Search compares a query only with the set whose model made it.';
COMMENT ON COLUMN learnings.gemini_embedding_model IS
  'The Gemini model that produced gemini_embedding; the sweep re-embeds rows made by another model.';
COMMENT ON COLUMN learnings.gemini_embedding_input_hash IS
  'learning_content_hash of the text behind gemini_embedding; the sweep re-embeds rows whose content no longer hashes to it.';
COMMENT ON COLUMN learnings.gemini_embedded_at IS 'When gemini_embedding was written.';

-- A rejection is per model, so one provider's rejection does not replace the other's.
ALTER TABLE embedding_rejections DROP CONSTRAINT embedding_rejections_pkey;
ALTER TABLE embedding_rejections
  ADD CONSTRAINT embedding_rejections_pkey PRIMARY KEY (learning_id, model);
COMMENT ON TABLE embedding_rejections IS
  'The provider permanently rejected this version of the learning (for example an input over the token limit) under this model. sweep-embeddings.sql skips a learning while its version and the model match, so an edit or a model change makes it eligible again. One row per learning and model, so each provider keeps its own.';
