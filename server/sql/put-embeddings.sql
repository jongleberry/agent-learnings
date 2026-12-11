-- Writes each vector into the set of provider $5 ('openai' or 'gemini'), leaving the other
-- provider's set as it is, and only while the learning is still at the version that was embedded.
UPDATE learnings AS learning SET
  openai_embedding = CASE WHEN $5 = 'openai' THEN input.embedding::vector(1536) ELSE learning.openai_embedding END,
  openai_embedding_model = CASE WHEN $5 = 'openai' THEN $4 ELSE learning.openai_embedding_model END,
  openai_embedded_at = CASE WHEN $5 = 'openai' THEN now() ELSE learning.openai_embedded_at END,
  openai_embedding_input_hash = CASE WHEN $5 = 'openai'
    THEN learning_content_hash(learning.title, learning.description, learning.markdown)
    ELSE learning.openai_embedding_input_hash END,
  gemini_embedding = CASE WHEN $5 = 'gemini' THEN input.embedding::vector(1536) ELSE learning.gemini_embedding END,
  gemini_embedding_model = CASE WHEN $5 = 'gemini' THEN $4 ELSE learning.gemini_embedding_model END,
  gemini_embedded_at = CASE WHEN $5 = 'gemini' THEN now() ELSE learning.gemini_embedded_at END,
  gemini_embedding_input_hash = CASE WHEN $5 = 'gemini'
    THEN learning_content_hash(learning.title, learning.description, learning.markdown)
    ELSE learning.gemini_embedding_input_hash END
FROM unnest($1::uuid[], $2::integer[], $3::text[]) AS input(id, version, embedding)
WHERE learning.id = input.id AND learning.version = input.version AND NOT learning.archived
  AND $5 IN ('openai', 'gemini')
