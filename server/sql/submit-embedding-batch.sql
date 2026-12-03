UPDATE embedding_batches SET provider_batch_id = $2, status = 'submitted', submitted_at = now()
WHERE id = $1 AND status = 'pending'
