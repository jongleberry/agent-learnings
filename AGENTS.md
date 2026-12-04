# Agent rules

- Agent Learnings is a local development tool for one owner, not a hosted service. Design and review for a single local deployment; [REVIEWS.md](REVIEWS.md) lists what is in and out of scope.
- It has not launched. Breaking API, schema and setting changes need no compatibility path, backfill or rollback plan. Say in the PR description what changed and that an existing database needs `migrate`.
- Keep `plugins/claude-code/skills` and `plugins/codex/skills` identical.
- Name temporary test databases `voucha_tmp_<name>`.
- `pnpm lint` and `pnpm test` (with the per-file coverage gate in `vitest.config.mts`) must pass.
