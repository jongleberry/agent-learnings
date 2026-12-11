-- One page of the embedding sweep: scan up to $2 active learnings after the id $1 and flag the
-- ones that need an embedding in the set of provider $4. A learning needs one when that set has
-- none, when another model made it, or when its content no longer hashes to the embedded text. The
-- other provider's set is never read or changed. Rows the provider permanently rejected at this
-- version under this model are not flagged.
SELECT id, version,
  CASE $4::text
    WHEN 'openai' THEN openai_embedding IS NULL OR openai_embedding_model IS DISTINCT FROM $3
      OR openai_embedding_input_hash IS DISTINCT FROM learning_content_hash(title, description, markdown)
    WHEN 'gemini' THEN gemini_embedding IS NULL OR gemini_embedding_model IS DISTINCT FROM $3
      OR gemini_embedding_input_hash IS DISTINCT FROM learning_content_hash(title, description, markdown)
  END AND NOT EXISTS (
    SELECT 1 FROM embedding_rejections AS rejection
    WHERE rejection.learning_id = page.id AND rejection.version = page.version
      AND rejection.model = $3
  ) AS stale
FROM (
  SELECT id, version, title, description, markdown,
    openai_embedding, openai_embedding_model, openai_embedding_input_hash,
    gemini_embedding, gemini_embedding_model, gemini_embedding_input_hash
  FROM learnings WHERE NOT archived AND id > $1 ORDER BY id LIMIT $2
) AS page
ORDER BY id
