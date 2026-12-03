UPDATE learnings SET embedding = $3::vector(1536)
WHERE id = $1 AND version = $2 AND NOT archived
