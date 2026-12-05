-- Active learnings with a saved scope that matches none of the listed files.
-- $1 repository, $2 the files of one checkout (root-anchored, each with its leading /), $3 whether
-- default-branch learnings (branch IS NULL) match, $4 the branch names that match or NULL for
-- every branch.
--
-- A scope is live when it is the root, a file in the list, a folder with a listed file under it,
-- or a glob that matches a listed file. Every other scope is stale. All-stale learnings come
-- first, then the least recently updated.
WITH stale AS (
  SELECT learning.id,
    ARRAY(
      SELECT saved.scope FROM unnest(learning.paths) WITH ORDINALITY AS saved(scope, position)
      WHERE NOT (
        saved.scope = '/'
        OR CASE
          WHEN saved.scope ~ '[*?]' THEN EXISTS (
            SELECT 1 FROM unnest($2::text[]) AS listed(file)
            -- no-mistakes-disable-next-line postgres-no-transformed-uuid-predicates: compares text path scopes, not uuids
            WHERE listed.file ~ learning_glob_regex(saved.scope)
          )
          -- no-mistakes-disable-next-line postgres-no-transformed-uuid-predicates: compares text path scopes, not uuids
          WHEN right(saved.scope, 1) = '/' THEN EXISTS (
            SELECT 1 FROM unnest($2::text[]) AS listed(file)
            -- no-mistakes-disable-next-line postgres-no-transformed-uuid-predicates: compares text path scopes, not uuids
            WHERE starts_with(listed.file, saved.scope)
          )
          ELSE saved.scope = ANY($2::text[])
        END
      )
      ORDER BY saved.position
    ) AS stale_scopes
  -- no-mistakes-disable-next-line postgres-bounded-statements: a clean-up report covers every active learning of one repository, which is one person's set
  FROM learnings AS learning
  WHERE learning.repository = $1 AND NOT learning.archived
    AND ($4::text[] IS NULL OR learning.branch = ANY($4::text[]) OR ($3::boolean AND learning.branch IS NULL))
)
SELECT learning.id, learning.repository, learning.paths, learning.title, learning.description,
  learning.branch, learning.version, to_json(learning.created_at) #>> '{}' AS "createdAt",
  to_json(learning.updated_at) #>> '{}' AS "updatedAt", stale.stale_scopes AS "staleScopes",
  cardinality(stale.stale_scopes) = cardinality(learning.paths) AS "allStale",
  /* fragment:learning-usage */ AS usage
-- no-mistakes-disable-next-line postgres-bounded-statements: a clean-up report covers every active learning of one repository, which is one person's set
FROM stale JOIN learnings AS learning ON learning.id = stale.id
-- no-mistakes-disable-next-line postgres-no-transformed-uuid-predicates: compares text path scopes, not uuids
WHERE cardinality(stale.stale_scopes) > 0
ORDER BY "allStale" DESC, learning.updated_at, learning.id
