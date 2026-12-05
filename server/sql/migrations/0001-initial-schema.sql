CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE learning_machines (
  name text CONSTRAINT learning_machines_pkey PRIMARY KEY,
  token_hash bytea NOT NULL CONSTRAINT learning_machines_token_hash_key UNIQUE,
  CONSTRAINT learning_machines_name_check CHECK (name <> '')
);

-- The one definition of the text that is embedded: title, description, and Markdown, one per line.
CREATE FUNCTION learning_content_hash(title text, description text, markdown text) RETURNS bytea
LANGUAGE sql IMMUTABLE AS $$
  SELECT sha256(convert_to(title || E'\n' || description || E'\n' || markdown, 'UTF8'))
$$;

COMMENT ON FUNCTION learning_content_hash(text, text, text) IS
  'SHA-256 of the embedded text. put-embeddings.sql stores it and sweep-embeddings.sql compares against it.';

-- A path scope is root-anchored: `/` is the whole repository, a scope ending in `/` is a folder,
-- and any other scope is a file. `*`, `**` and `?` make a scope a glob; every other character,
-- including `[` and `]`, is literal.

-- The regular expression a glob scope matches: `**/` spans any folders, `**` any characters,
-- `*` any characters within one folder, and `?` one character within one folder. A glob ending in
-- `/` names folders, so it matches every path under them.
CREATE FUNCTION learning_glob_regex(glob text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT '^' || replace(replace(replace(replace(replace(replace(
    regexp_replace(glob, '([.+^$(){}|\\[\]])', '\\\1', 'g'),
    '**/', E'\u0001'), '**', E'\u0002'), '*', '[^/]*'), '?', '[^/]'),
    E'\u0001', '(?:.*/)?'), E'\u0002', '.*') || CASE WHEN right(glob, 1) = '/' THEN '' ELSE '$' END
$$;

-- The fixed part of a scope before its first glob character, cut back to a folder when a glob
-- follows. It ranks how specific a scope is and decides which folders a glob reaches into.
CREATE FUNCTION learning_scope_prefix(scope text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE WHEN scope ~ '[*?]'
    THEN substring(substring(scope FROM '^[^*?]*') FROM '^.*/')
    ELSE scope
  END
$$;

-- Whether a saved scope applies to a requested path: the root applies everywhere, a scope applies
-- to itself, a folder applies to everything under it, and a requested folder also takes in every
-- scope under it. A glob applies to the paths it matches. For a requested folder, a glob also
-- applies when its fixed prefix is under the folder or above it; the second case can include a
-- glob that matches nothing in that folder.
CREATE FUNCTION learning_scope_matches(scope text, requested text) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE
    WHEN scope = '/' OR scope = requested THEN true
    WHEN scope ~ '[*?]' THEN requested ~ learning_glob_regex(scope)
      OR (right(requested, 1) = '/' AND (
        starts_with(learning_scope_prefix(scope), requested)
        OR starts_with(requested, learning_scope_prefix(scope))
      ))
    WHEN right(scope, 1) = '/' AND starts_with(requested, scope) THEN true
    ELSE right(requested, 1) = '/' AND starts_with(scope, requested)
  END
$$;

CREATE TABLE learnings (
  id uuid DEFAULT uuidv7() CONSTRAINT learnings_pkey PRIMARY KEY,
  repository text NOT NULL,
  paths text[] NOT NULL CONSTRAINT learnings_paths_check CHECK (cardinality(paths) > 0),
  title text NOT NULL,
  description text NOT NULL,
  markdown text NOT NULL,
  source jsonb NOT NULL,
  branch text CONSTRAINT learnings_branch_check CHECK (branch <> ''),
  version integer NOT NULL DEFAULT 1,
  archived boolean NOT NULL DEFAULT false,
  note text,
  machine text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  embedding vector(1536),
  embedding_model text,
  embedding_input_hash bytea,
  embedded_at timestamptz,
  search_document tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('pg_catalog.english', title), 'A') ||
    setweight(to_tsvector('pg_catalog.english', description), 'B') ||
    setweight(to_tsvector('pg_catalog.english', markdown), 'C')
  ) STORED,
  CONSTRAINT learnings_embedding_nonzero CHECK (vector_norm(embedding) > 0),
  CONSTRAINT learnings_embedding_provenance CHECK (
    (embedding IS NULL) = (embedding_model IS NULL)
    AND (embedding IS NULL) = (embedding_input_hash IS NULL)
    AND (embedding IS NULL) = (embedded_at IS NULL)
  )
);

COMMENT ON COLUMN learnings.paths IS
  'Root-anchored scopes the learning applies to; `/` is the whole repository. See learning_scope_matches.';
COMMENT ON COLUMN learnings.branch IS
  'NULL is the default branch. A name is a learning about a change not yet merged there; promotion after the merge updates it to NULL in place.';
COMMENT ON COLUMN learnings.description IS
  'A short summary that search returns in place of the Markdown.';
COMMENT ON COLUMN learnings.updated_at IS
  'When the current version was saved. Search orders by it for `since` and breaks ranking ties with it.';
COMMENT ON COLUMN learnings.embedding_model IS
  'The model that produced embedding; the embedding sweep re-embeds rows made by another model.';
COMMENT ON COLUMN learnings.embedding_input_hash IS
  'learning_content_hash of the text that was embedded; the sweep re-embeds rows whose content no longer hashes to it.';
COMMENT ON COLUMN learnings.embedded_at IS 'When embedding was written.';

CREATE INDEX learnings_repository_updated_idx ON learnings (repository, archived, updated_at, id);
CREATE INDEX learnings_active_id_idx ON learnings (id) WHERE NOT archived;
CREATE INDEX learnings_text_idx ON learnings USING gin (search_document);
CREATE INDEX learnings_title_trgm_idx ON learnings USING gin (title gin_trgm_ops);
CREATE INDEX learnings_description_trgm_idx ON learnings USING gin (description gin_trgm_ops);
CREATE INDEX learnings_markdown_trgm_idx ON learnings USING gin (markdown gin_trgm_ops);

COMMENT ON INDEX learnings_title_trgm_idx IS
  'Trigram indexes let `contains` find a literal, case-insensitive substring without scanning every learning. Substrings shorter than 3 characters cannot use them, so the search contract rejects them.';

CREATE TABLE learning_revisions (
  id uuid NOT NULL CONSTRAINT learning_revisions_learning_fkey
    REFERENCES learnings (id) ON DELETE CASCADE,
  version integer NOT NULL,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT learning_revisions_pkey PRIMARY KEY (id, version)
);

COMMENT ON TABLE learning_revisions IS
  'Store.history reads all revisions for the lifetime of a learning.';

CREATE TABLE learning_links (
  id uuid DEFAULT uuidv7() CONSTRAINT learning_links_pkey PRIMARY KEY,
  from_id uuid NOT NULL CONSTRAINT learning_links_from_fkey
    REFERENCES learnings (id) ON DELETE CASCADE,
  to_id uuid NOT NULL CONSTRAINT learning_links_to_fkey
    REFERENCES learnings (id) ON DELETE CASCADE,
  reason text NOT NULL,
  source jsonb NOT NULL,
  machine text NOT NULL,
  CONSTRAINT learning_links_distinct_endpoints CHECK (from_id <> to_id),
  CONSTRAINT learning_links_endpoints_key UNIQUE (from_id, to_id)
);

COMMENT ON TABLE learning_links IS
  'Links may join learnings of different repositories.';

CREATE INDEX learning_links_to_idx ON learning_links (to_id);

CREATE TABLE embedding_rejections (
  learning_id uuid NOT NULL CONSTRAINT embedding_rejections_pkey PRIMARY KEY
    CONSTRAINT embedding_rejections_learning_fkey REFERENCES learnings (id) ON DELETE CASCADE,
  version integer NOT NULL,
  model text NOT NULL,
  rejected_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE embedding_rejections IS
  'The provider permanently rejected this version of the learning (for example an input over the token limit) under this model. sweep-embeddings.sql skips a learning while its version and the model match, so an edit or a model change makes it eligible again.';

CREATE TABLE learning_usage_daily (
  learning_id uuid NOT NULL CONSTRAINT learning_usage_daily_learning_fkey
    REFERENCES learnings (id) ON DELETE CASCADE,
  day date NOT NULL,
  search_hits integer NOT NULL DEFAULT 0
    CONSTRAINT learning_usage_daily_search_hits_check CHECK (search_hits >= 0),
  reads integer NOT NULL DEFAULT 0
    CONSTRAINT learning_usage_daily_reads_check CHECK (reads >= 0),
  CONSTRAINT learning_usage_daily_pkey PRIMARY KEY (learning_id, day)
);

COMMENT ON TABLE learning_usage_daily IS
  'How often each learning is used, in UTC daily buckets, so its usefulness can be judged. Every learning response totals it through the learning-usage SQL fragment. A bucket row exists only for a day with use and lives as long as its learning; there is at most one row per learning per day, so no pruning is needed yet.';
COMMENT ON COLUMN learning_usage_daily.search_hits IS
  'Times the learning was returned by POST /v1/search; similar suggestions on create are not counted.';
COMMENT ON COLUMN learning_usage_daily.reads IS
  'Times the learning was fetched by id with GET /v1/learnings/:id.';
