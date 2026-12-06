# Agent rules

- Agent Learnings is a local development tool for one owner, not a hosted service. Design and review for a single local deployment; [REVIEWS.md](REVIEWS.md) lists what is in and out of scope ([REVIEW.md](REVIEW.md) states the same for code-review bots), and the [README](README.md) covers setup and usage.
- It has not launched. Breaking API, schema and setting changes need no compatibility path, backfill or rollback plan. Say in the PR description what changed and that an existing database needs `migrate`.
- The service and its clients have no git access. Agents pass the git context themselves: the repository, the paths they want learnings for, and any branch, PR, or commit. Never read `git diff` or other git state in the server, CLI, or MCP client: an agent chooses which files of a diff to search, and may want only some of them.
- The plugins register the MCP server only and hold no skills. A tool's contract (argument shapes and semantics) lives in the MCP tool descriptions, the server instructions in `client/mcp.mts`, the schema `.describe()` text in `shared/`, and the CLI help. Keep them in step with [docs/api.md](docs/api.md). When to search, write, and promote is the `agent-journaling` plugin's policy in the `ratchet-stack` marketplace, not this repository's.
- Never use the `pull_request_target` workflow trigger: it runs with the base repository's token and secrets while handling pull-request code. Use `pull_request`.
- Name temporary test databases `voucha_tmp_<name>`.
- `pnpm lint` and `pnpm test` (with the per-file coverage gate in `vitest.config.mts`) must pass.
