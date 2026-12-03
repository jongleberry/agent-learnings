DELETE FROM embedding_batches WHERE id IN (
  SELECT id FROM embedding_batches
  WHERE status IN ('completed', 'partial', 'failed') AND resolved_at < now() - interval '30 days'
  ORDER BY resolved_at LIMIT $1
)
