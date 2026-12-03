SELECT id, provider_batch_id AS "providerBatchId", model FROM embedding_batches
WHERE status = 'submitted' ORDER BY checked_at NULLS FIRST, id LIMIT $1
