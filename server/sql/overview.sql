-- Counts of learnings for one repository, as one row.
-- $1 repository, $2 whether default-branch learnings (branch IS NULL) match, $3 the branch names
-- that match or NULL for every branch, $4 the folder depth.
--
-- A scope falls in a folder: a file in its parent folder, a folder in itself, a glob in the folder
-- of its fixed prefix, and the root in /. The folder is cut to $4 segments. A learning counts once
-- in each distinct folder its scopes reach.
WITH chosen AS (
  SELECT learning.id, learning.paths, learning.branch, learning.archived
  FROM learnings AS learning
  WHERE learning.repository = $1
    AND ($3::text[] IS NULL OR learning.branch = ANY($3::text[]) OR ($2::boolean AND learning.branch IS NULL))
), folders AS (
  SELECT folder, count(*) AS count
  FROM (
    SELECT DISTINCT chosen.id,
      COALESCE((regexp_match(
        CASE
          WHEN saved.scope ~ '[*?]' THEN learning_scope_prefix(saved.scope)
          WHEN right(saved.scope, 1) = '/' THEN saved.scope
          ELSE substring(saved.scope FROM '^.*/')
        END,
        '^(?:/[^/]+){1,' || $4::int || '}'
      ))[1] || '/', '/') AS folder
    FROM chosen CROSS JOIN LATERAL unnest(chosen.paths) AS saved(scope)
    WHERE NOT chosen.archived
  ) AS reached
  GROUP BY folder
), branches AS (
  SELECT branch, count(*) AS active FROM chosen WHERE NOT archived GROUP BY branch
)
SELECT
  (SELECT count(*) FROM chosen WHERE NOT archived)::int AS active,
  (SELECT count(*) FROM chosen WHERE archived)::int AS archived,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object('branch', branch, 'active', active) ORDER BY branch NULLS FIRST)
    FROM branches
  ), '[]'::jsonb) AS "byBranch",
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object('folder', folder, 'count', count) ORDER BY count DESC, folder COLLATE "C")
    FROM folders
  ), '[]'::jsonb) AS folders
