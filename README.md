# Agent Learnings

Share repository lessons between coding agents. Search before planning or reviewing, and save verified gotchas with the files they apply to and the evidence behind them.

Agent Learnings runs locally or in the cloud. It includes a REST API, a CLI, a stdio MCP server, and Claude Code and Codex plugins. It requires Node.js 26 or newer and PostgreSQL 18 or newer with pgvector.

## Run locally

Source installs exclude ARMv7 Linux and 32-bit x86 Windows because neither Node.js 26 nor pnpm 12 publishes official binaries for those platforms. See the [Node.js binary targets](https://github.com/nodejs/node/blob/v26.0.0/BUILDING.md#official-binary-platforms-and-toolchains) and [pnpm supported platforms](https://pnpm.io/installation#supported-platforms).

Install pnpm and check that `pnpm --version` matches the pin in `package.json` before starting.

Start PostgreSQL, compile the service, and provision a machine token.

```sh
docker compose up -d --wait db
pnpm install --frozen-lockfile
pnpm build
export DATABASE_URL=postgresql://agent_learnings:agent_learnings@127.0.0.1:55432/agent_learnings
pnpm start migrate
pnpm --silent start token my-machine
pnpm start
```

Save the value printed by the token command as `AGENT_LEARNINGS_TOKEN` in your shell or MCP client's environment. Each machine can use its own token. Running the command again with the same machine name replaces the previous token. The service defaults to `127.0.0.1:8787`. Set `AGENT_LEARNINGS_URL` when clients use another address.

To run the app in Docker as well, use `docker compose run --rm app node dist/server/server.mjs migrate` and `docker compose run --rm app node dist/server/server.mjs token my-machine`, then `docker compose up -d app`. Keep the default loopback binding for local use. For remote access, use TLS and set a private `DATABASE_URL` for the app. Run the migration before starting any new version, including an upgrade of an existing database: `pnpm start migrate` from a checkout, or `docker compose build app && docker compose run --rm app node dist/server/server.mjs migrate` before `docker compose up -d app`. Migrations are safe to rerun.

### Semantic search and the embedding worker

Embeddings are written by a separate worker process through a [Valkey](https://valkey.io/) queue (glide-mq). The API queues each saved version for indexing, so a create or revision never waits on OpenAI. The only synchronous embedding call is a `semantic` or `hybrid` search, which embeds its query.

- Set `VALKEY_URL` (for example `redis://127.0.0.1:6379`) on the API and the worker. Without it the API still serves path and keyword search, but queues nothing and logs that indexing is off.
- Set `OPENAI_API_KEY` on the worker to embed learnings, and on the API to embed search queries. The server sends the learning title and Markdown, and the query text, to OpenAI.
- Run the worker with `pnpm start worker` (`node dist/server/server.mjs worker`); `docker compose up -d` starts it as the `worker` service. It also runs a sweep every 5 minutes that queues learnings with no embedding, an embedding from a different `EMBEDDING_MODEL`, or content that changed, and a Batch API poller. The worker checks every minute that both recurring schedules still exist in Valkey and writes back any that a flush removed. A sweep page with at least `EMBEDDING_BATCH_THRESHOLD` (default 500) stale learnings is submitted to the OpenAI Batch API at half price with a 24 hour window; smaller backlogs use one request for up to `EMBEDDING_REQUEST_SIZE` jobs. A batch still unfinished 25 hours after submission is cancelled and its learnings return to the sweep. If OpenAI rejects one learning's text (for example an input over the token limit), the others in its request still get vectors, and the sweep skips that version until it is edited or `EMBEDDING_MODEL` changes. While `EMBEDDING_MODEL` changes, semantic search compares only vectors made by the current model; keyword and path scoring still apply.
- Tune with `EMBEDDING_MODEL` (default `text-embedding-3-small`, 1536 dimensions), `EMBEDDING_CONCURRENCY`, `EMBEDDING_REQUEST_SIZE`, `EMBEDDING_REQUESTS_PER_MINUTE`, `EMBEDDING_SWEEP_INTERVAL_MS`, `EMBEDDING_SWEEP_SCAN`, `EMBEDDING_BATCH_THRESHOLD` and `EMBEDDING_BATCH_POLL_INTERVAL_MS`. Each has a validated range. `EMBEDDING_REQUESTS_PER_MINUTE` (default 600) limits provider requests, not jobs: one request combines up to `EMBEDDING_REQUEST_SIZE` jobs.
- Set `EMBEDDING_BATCH_API=off` (default `on`) to keep backlog indexing on the direct embeddings endpoint. Retention differs. The direct endpoint keeps no application state at OpenAI and is eligible for Zero Data Retention. The Batch API uploads each backlog page's learning titles and Markdown as a file to OpenAI Files, which is not Zero Data Retention eligible. The worker deletes that file if the batch cannot be created, and the file expires after 3 days at the latest, but OpenAI can retain uploaded batch input and output files for up to 30 days. Turn the Batch API off for deployments that require Zero Data Retention. Turning it off also stops uploads of batches already reserved but not yet sent: their learnings are embedded directly. Batches already at OpenAI are still collected. The Compose worker reads the setting from your shell or `.env`.

Upgrading from a version before the embedding queue: stop the old server (and any process that writes learnings) before running `migrate`. Migration 0002 adds embedding provenance that the old server's writes do not satisfy. Rolling back after migration 0002 is not supported; restore the database from a backup taken before the upgrade.

## Use the CLI and MCP

Install the CLI with `npm install --global agent-learnings` when available on npm. From a source checkout, use `node dist/client/cli.mjs` or install the package locally with `npm install --global .` after building. Rerun `npm install --global .` after each rebuild that moves an entry point, so npm refreshes the `agent-learnings` link.

```sh
agent-learnings search '{"repository":"Vouchington/Vouchington","mode":"path","paths":["src/payments/charge.ts"]}'
agent-learnings search '{"repository":"Vouchington/Vouchington","mode":"path"}' --changed --base origin/main
agent-learnings add '{"repository":"Vouchington/Vouchington","paths":["src/payments/"],"title":"Keep retries idempotent","markdown":"Reuse the existing idempotency key when retrying a charge.","source":{"harness":"codex","model":"sol","sessionId":"review-123","pr":123}}'
```

Upload or install the matching plugin directory from [plugins](plugins/) in your client, with `agent-learnings` on its PATH. Alternatively, register `agent-learnings mcp` as a stdio MCP server and provide the API URL and token through its environment.

The CLI returns JSON and accepts the same input objects as the HTTP and MCP tools. Run `agent-learnings --help` for the command list. Authenticated clients can read and mutate any repository stored in the service.

## Reference

- [HTTP API](docs/api.md) for authentication, search modes, request bodies, and errors.
- [MCP](docs/mcp.md) for client setup, tool arguments, and examples.
- [Agent skill](plugins/codex/skills/agent-learnings/SKILL.md) for planning, review, and learning maintenance.

## Development

`pnpm lint` runs Oxfmt, type-aware Oxlint, strict TypeScript, dependency-cruiser, Knip, and lockfile deduplication. CI also checks workflow syntax and security, committed secrets, file complexity, dependency licenses and vulnerabilities, the npm package, and the container build.

Run `pnpm test` with `TEST_DATABASE_URL` pointing at a temporary PostgreSQL 18 database whose name starts with `voucha_tmp_` (for example `postgresql://user:password@127.0.0.1:5432/voucha_tmp_agent_learnings`), and `TEST_VALKEY_URL` pointing at a disposable Valkey 7 or newer instance reachable from the host (for example `redis://127.0.0.1:6379`). The Compose Valkey service publishes no host port, so start a separate one, such as `docker run --rm -p 127.0.0.1:6379:6379 valkey/valkey:8`. Tests use pgvector and fake the OpenAI boundary. CI requires 100% statements, branches, functions, and lines for every source file.

### Urgent dependency security fixes

If pnpm's release-age check blocks a security patch, start from the branch that still locks the vulnerable release. Before running `pnpm audit --fix=update`, use a clean worktree or save copies of `pnpm-lock.yaml` and `pnpm-workspace.yaml` with any existing edits. pnpm can update the lockfile and add an exact `package@version` entry to `minimumReleaseAgeExclude`. Review the diff against the advisory. If audit leaves the target advisory open or proposes unrelated fixes, restore both files from the clean starting commit or your saved copies before starting the targeted procedure below. A fixed version outside an exact direct dependency pin requires a change to `package.json`.

If a security PR already locks the fixed version, add the exact exception to `pnpm-workspace.yaml`. When applying a patch manually, add the same exception and update the dependency. Set the fixed version in `package.json` for a direct dependency. For a transitive dependency, refresh the lockfile within its parent's supported range or upgrade the parent to a release that admits the fix. In each case, verify the resolved version in `pnpm-lock.yaml` and run a fresh `pnpm install --frozen-lockfile`. Remove the exception once a frozen install passes without it.

This lockfile procedure covers source and container installs. To deliver a transitive fix to users who install the CLI with npm, publish with a dependency range that requires the fix and verify the resolved version in a fresh install of the packed CLI.

## License

[MIT](LICENSE)
