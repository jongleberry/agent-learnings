SELECT id FROM embedding_batches
WHERE status = 'pending' AND created_at < now() - make_interval(secs => $2)
ORDER BY created_at LIMIT $1
