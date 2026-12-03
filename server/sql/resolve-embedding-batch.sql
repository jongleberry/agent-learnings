WITH resolved AS (
  UPDATE embedding_batches SET status = $2, resolved_at = now()
  WHERE id = $1 AND status IN ('pending', 'submitted')
  RETURNING id
)
DELETE FROM embedding_batch_items
WHERE batch_id IN (SELECT id FROM resolved)
RETURNING learning_id AS id, version
