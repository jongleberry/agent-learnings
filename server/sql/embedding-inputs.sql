-- The current text of the given active learnings that still need a vector from model $2 in the set
-- of provider $3: none, one from another model, or one whose content changed. A retried job skips
-- vectors already saved.
SELECT id, version, title, description, markdown FROM learnings
WHERE id = ANY($1::uuid[]) AND NOT archived
  AND CASE $3::text
    WHEN 'openai' THEN openai_embedding IS NULL OR openai_embedding_model IS DISTINCT FROM $2
      OR openai_embedding_input_hash IS DISTINCT FROM learning_content_hash(title, description, markdown)
    WHEN 'gemini' THEN gemini_embedding IS NULL OR gemini_embedding_model IS DISTINCT FROM $2
      OR gemini_embedding_input_hash IS DISTINCT FROM learning_content_hash(title, description, markdown)
  END
