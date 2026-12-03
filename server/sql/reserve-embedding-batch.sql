WITH batch AS (
  INSERT INTO embedding_batches (model) VALUES ($1) RETURNING id
), items AS (
  INSERT INTO embedding_batch_items (batch_id, learning_id, version)
  SELECT batch.id, input.id, input.version
  FROM batch CROSS JOIN unnest($2::uuid[], $3::integer[]) AS input(id, version)
  WHERE EXISTS (SELECT 1 FROM learnings WHERE id = input.id)
  ON CONFLICT DO NOTHING
)
SELECT id FROM batch
