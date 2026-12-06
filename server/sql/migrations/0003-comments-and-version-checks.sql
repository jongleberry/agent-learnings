COMMENT ON TABLE learning_machines IS
  'The machines allowed to call the API; a token is stored only as a hash, and authenticate-machine.sql looks it up.';

COMMENT ON TABLE learnings IS
  'The current version of each learning; learning_revisions keeps every earlier version.';

ALTER TABLE learnings
  ADD CONSTRAINT learnings_version_check CHECK (version >= 0);
ALTER TABLE learning_revisions
  ADD CONSTRAINT learning_revisions_version_check CHECK (version >= 0);
ALTER TABLE embedding_rejections
  ADD CONSTRAINT embedding_rejections_version_check CHECK (version >= 0);
