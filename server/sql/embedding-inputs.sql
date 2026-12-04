-- The current text of the given active learnings that still need a vector from model $2: none,
-- one from another model, or one whose content changed. A retried job skips vectors already saved.
SELECT id, version, title, description, markdown FROM learnings
WHERE id = ANY($1::uuid[]) AND NOT archived
  AND (
    embedding IS NULL OR embedding_model IS DISTINCT FROM $2
    OR embedding_input_hash IS DISTINCT FROM learning_content_hash(title, description, markdown)
  )
