SELECT id, version, title, markdown FROM learnings WHERE id = ANY($1::uuid[]) AND NOT archived
