CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX learnings_active_title_trgm_idx ON learnings USING gin (title gin_trgm_ops)
  WHERE NOT archived;
CREATE INDEX learnings_active_markdown_trgm_idx ON learnings USING gin (markdown gin_trgm_ops)
  WHERE NOT archived;

COMMENT ON INDEX learnings_active_title_trgm_idx IS
  'Trigram index over active learning titles, so the exact search mode finds a literal, case-insensitive substring without scanning every learning. Queries shorter than 3 characters cannot use it, so the search contract rejects them.';
COMMENT ON INDEX learnings_active_markdown_trgm_idx IS
  'Trigram index over active learning Markdown, for the same exact search substring match as the title index.';
