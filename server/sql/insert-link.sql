INSERT INTO learning_links (from_id, to_id, reason, source, machine)
SELECT $1::uuid, $2::uuid, $3, $4, $5
WHERE $1 <> $2
  AND EXISTS (SELECT 1 FROM learnings WHERE id = $1)
  AND EXISTS (SELECT 1 FROM learnings WHERE id = $2)
ON CONFLICT (from_id, to_id) DO NOTHING
