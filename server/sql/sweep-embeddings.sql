-- One page of the embedding sweep: scan up to $2 active learnings after the id $1 and flag the
-- ones that need an embedding. A learning needs one when it has none, when another model made it,
-- or when its content no longer hashes to the embedded text. Rows reserved by an unresolved batch
-- for this version, or that the provider permanently rejected at this version under this model,
-- are not flagged.
SELECT id, version,
  (
    embedding IS NULL OR embedding_model IS DISTINCT FROM $3
    OR embedding_input_hash IS DISTINCT FROM learning_content_hash(title, markdown)
  ) AND NOT EXISTS (
    SELECT 1 FROM embedding_batch_items AS item
    WHERE item.learning_id = page.id AND item.version = page.version
  ) AND NOT EXISTS (
    SELECT 1 FROM embedding_rejections AS rejection
    WHERE rejection.learning_id = page.id AND rejection.version = page.version
      AND rejection.model = $3
  ) AS stale
FROM (
  SELECT id, version, title, markdown, embedding, embedding_model, embedding_input_hash
  FROM learnings WHERE NOT archived AND id > $1 ORDER BY id LIMIT $2
) AS page
ORDER BY id
