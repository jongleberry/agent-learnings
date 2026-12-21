# Agent Learnings

Structured memory about your codebases, for your coding agents. Like the repository knowledge that hosted code reviewers such as CodeRabbit and Greptile build up, but your own agents read it while they plan and implement, not only at review time. Every agent and code reviewer you run adds to it: they search it before working on a file, and save the gotchas they verified, with the files they apply to and the evidence behind them.

It is not a general memory system. Every learning belongs to a repository and is scoped to paths in it, so an agent finds what applies to the files it is about to change. Use it with the `agent-journaling` plugin from the [`ratchet-stack`](https://github.com/jongleberry/ratchet-stack) marketplace, which journals what sessions find to [agent-blackboard](https://github.com/jongleberry/agent-blackboard) and promotes what holds up into learnings here.

Agent Learnings is a self-hosted service for one owner's agents, run on your own machines. It includes a REST API, a CLI, a stdio MCP server, and Claude Code and Codex plugins. It requires Node.js 26 or newer and PostgreSQL 18 or newer with the pgvector and pg_trgm extensions. The Compose database image ships both, and `migrate` creates them. On another server, install the PostgreSQL contrib package if the pg_trgm extension files are missing. If the migrating role cannot create the extension, have a privileged role run `CREATE EXTENSION pg_trgm` in the target database before running `migrate`.

## What a learning looks like

An agent saves a learning with the files it applies to, a short title and description, the full guidance in Markdown, and where it came from:

```json
{
  "repository": "example/payments",
  "paths": ["/src/payments/", "/**/*.retry.test.ts"],
  "title": "Reuse the idempotency key when retrying a charge",
  "description": "A retry with a new key charges the card twice. Pass the key from the first attempt.",
  "markdown": "Applies to every retry of `charge()`...\n\nEvidence: the duplicate charge in #412.",
  "source": { "harness": "claude-code", "model": "claude-opus-5-5", "sessionId": "…", "pr": 412 },
  "branch": null
}
```

A search for `/src/payments/charge.ts` returns it, because its `/src/payments/` scope covers that file. Search returns the description, not the Markdown, along with the links to related learnings and how often it was used; the agent fetches the Markdown of the ones it needs by id:

```json
{
  "id": "0193f1c2-…",
  "repository": "example/payments",
  "paths": ["/src/payments/", "/**/*.retry.test.ts"],
  "title": "Reuse the idempotency key when retrying a charge",
  "description": "A retry with a new key charges the card twice. Pass the key from the first attempt.",
  "branch": null,
  "version": 2,
  "archived": false,
  "createdAt": "2026-11-02T18:04:11.000Z",
  "updatedAt": "2026-12-01T09:30:00.000Z",
  "matchedPaths": ["/src/payments/"],
  "links": [
    {
      "learningId": "0193f1d8-…",
      "title": "Charges go through the queue, never inline",
      "reason": "Both apply to the retry path",
      "direction": "outgoing"
    }
  ],
  "usage": { "searchHits": 14, "reads": 5, "lastUsedAt": "2026-12-18" }
}
```

Every edit makes a new version, kept in the learning's history with a note on what changed. A learning on `branch` describes a change not yet merged. Merging the pull request does not change it: an agent promotes it by updating it with `branch: null` and the merge commit as `source.commit`. Search can also filter by text, rank by meaning with embeddings from OpenAI or Gemini, and find learnings nobody uses. To find learnings whose paths no longer exist, send the checkout's file list to `prune` (below). The [HTTP API](docs/api.md) covers every field.

## Run locally

Agent Learnings runs on 64-bit Linux and macOS. Windows is not supported. ARMv7 Linux is excluded because neither Node.js 26 nor pnpm 12 publishes official binaries for it. See the [Node.js binary targets](https://github.com/nodejs/node/blob/v26.0.0/BUILDING.md#official-binary-platforms-and-toolchains) and [pnpm supported platforms](https://pnpm.io/installation#supported-platforms).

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

To run the app in Docker as well, use `docker compose run --rm app node dist/server/server.mjs migrate` and `docker compose run --rm app node dist/server/server.mjs token my-machine`, then `docker compose up -d app`. Keep the default loopback binding for local use. For remote access, use TLS and set a private `DATABASE_URL` for the app. Run the migration before starting any new version, including an upgrade of an existing database, and stop the old version first. From a checkout, stop the server and worker, then run `pnpm build` and `pnpm start migrate` before starting them again. With Docker:

```sh
docker compose stop app worker
docker compose build app worker
docker compose run --rm app node dist/server/server.mjs migrate
docker compose up -d app worker
```

Leave `worker` out of the last command when the embedding provider's key (`OPENAI_API_KEY`, or `GEMINI_API_KEY`) is not set. Migrations are safe to rerun.

The API caps a learning's title at `LEARNING_TITLE_MAX_CHARACTERS` (default 100, at most 1000) and its description at `LEARNING_DESCRIPTION_MAX_CHARACTERS` (default 500, at most 4000).

### Semantic search and the embedding worker

`semanticSearch` works with OpenAI or Gemini embeddings. Learnings that have no vector, such as those saved before you set a key or switched providers or models, are backfilled in batches: the worker's sweep queues them, and it embeds up to `EMBEDDING_REQUEST_SIZE` learnings per request, paced by your rate limits.

Embeddings are written by a separate worker process through a [Valkey](https://valkey.io/) queue (glide-mq). The API queues each saved version for indexing, so a create or revision never waits on the embedding provider. The only synchronous embedding call is a search with `semanticSearch`, which embeds its query. The API caches each query vector by model and the SHA-256 of the query text (never the text itself) in `query_embeddings`, kept forever, so a repeated query makes no provider call.

- Set `VALKEY_URL` on the API and the worker; it must use database 0, since the queues are separated by key prefix. With Compose, both services already point at its `valkey` service. Outside Compose, start a Valkey that the host can reach, for example `docker run -d --name agent-learnings-valkey -p 127.0.0.1:6379:6379 valkey/valkey:8`, and use `redis://127.0.0.1:6379`. Without it the API still serves every search filter, but queues nothing and logs that indexing is off.
- Choose the provider with `EMBEDDING_PROVIDER`: `openai` (the default) or `gemini`, on both the API and the worker. Set its key on the worker to embed learnings, and on the API to embed search queries: `OPENAI_API_KEY` for OpenAI, `GEMINI_API_KEY` (from [Google AI Studio](https://aistudio.google.com/apikey)) for Gemini. The server sends the learning title, description, and Markdown, and the query text, to that provider. Gemini embeds learnings as retrieval documents and queries as retrieval queries (with `taskType` on `gemini-embedding-001`, and as the text prefix its documentation gives on `gemini-embedding-2`, which refuses `taskType`; a `models/` prefix on `EMBEDDING_MODEL` is dropped), and takes at most 100 learnings per request (`EMBEDDING_REQUEST_SIZE` is refused above that). Each provider has its own set of embedding columns on a learning, so switching providers keeps the other provider's vectors: the sweep backfills the new provider's set, `semanticSearch` ranks by the set the query model made, and switching back re-embeds only learnings edited since. An edit clears both sets.
- Run the worker with `pnpm start worker` (`node dist/server/server.mjs worker`); `docker compose up -d` starts it as the `worker` service. Every 5 minutes it also sweeps for learnings with no embedding, an embedding from a different `EMBEDDING_MODEL`, or content that changed, and queues them. It checks every minute that the sweep's schedule still exists in Valkey and writes it back if a flush removed it. One request embeds up to `EMBEDDING_REQUEST_SIZE` learnings. If the provider rejects one learning's text (for example an input over the token limit), the others in its request still get vectors, and the sweep skips that version until it is edited or `EMBEDDING_MODEL` changes. While `EMBEDDING_MODEL` changes, `semanticSearch` ranks only learnings embedded by the current model; the filters and `textSearch` still apply to all of them.
- Rate limits: every request the worker sends to the provider, including one-by-one retries after a rejected request, first waits until it fits both `EMBEDDING_REQUESTS_PER_MINUTE` (default 500) and `EMBEDDING_TOKENS_PER_MINUTE` (default 500,000) over the last 60 seconds. Tokens are estimated at one per three characters, which overestimates English text. A job whose learnings would exceed the token budget sends them as several requests, saving each request's vectors before the next; a single learning estimated above the whole budget is sent alone once the minute is clear. Stopping the worker aborts requests still waiting for a permit and any in flight; their jobs are not failed and are replayed by stalled-job recovery. Set both below your provider account's limits for the embedding model. The limits apply per worker process, so run one worker. A backlog is paced by these limits rather than sent at once. If the provider still answers 429, the job retries with backoff, and the sweep re-queues anything left.
- Tune with `EMBEDDING_MODEL` (default `text-embedding-3-small` for OpenAI and `gemini-embedding-2`, Gemini's multimodal model, for Gemini, always at 1536 dimensions), `EMBEDDING_CONCURRENCY`, `EMBEDDING_REQUEST_SIZE`, `EMBEDDING_REQUESTS_PER_MINUTE`, `EMBEDDING_TOKENS_PER_MINUTE`, `EMBEDDING_SWEEP_INTERVAL_MS` and `EMBEDDING_SWEEP_SCAN`. Each has a validated range. Compose forwards each from your shell or `.env`, and passes `EMBEDDING_PROVIDER` and `EMBEDDING_MODEL` to both services, since the API embeds queries with the model the worker used.

Upgrading from a version before the embedding queue: stop the old server (and any process that writes learnings) before running `migrate`. Migration 0002 adds embedding provenance that the old server's writes do not satisfy. Rolling back after migration 0002 is not supported; restore the database from a backup taken before the upgrade. Migration 0004 renames the embedding columns to `openai_*` and adds a `gemini_*` set, so stop the server and the worker before running it as well.

## Use the CLI and MCP

Install the CLI with `npm install --global agent-learnings`. From a source checkout, run `dist/client/cli.mjs` after building (the build marks it executable, so a link to it works too) or install the package locally with `npm install --global .`. Rerun `npm install --global .` after each rebuild that moves an entry point, so npm refreshes the `agent-learnings` link.

```sh
agent-learnings search '{"repository":"Vouchington/Vouchington","paths":["/src/payments/charge.ts"]}'
agent-learnings add '{"repository":"Vouchington/Vouchington","paths":["/src/payments/"],"title":"Keep retries idempotent","description":"Reuse the idempotency key when retrying a charge.","markdown":"Reuse the existing idempotency key when retrying a charge.","source":{"harness":"codex","model":"sol","sessionId":"review-123","pr":123},"branch":null}'
```

Upload or install the matching plugin directory from [plugins](plugins/) in your client, with `agent-learnings` on its PATH. A plugin registers the MCP server only and holds no skills; install the `agent-journaling` plugin from the [`ratchet-stack`](https://github.com/jongleberry/ratchet-stack) marketplace for when to search and write. Alternatively, register `agent-learnings mcp` as a stdio MCP server and provide the API URL and token through its environment.

`agent-learnings prune` reports learnings with saved paths that match no file (`staleScopes` names them; `allStale` is true when every path is stale, false when only some are); the agent pipes in the list, which the CLI never reads from git: `git ls-tree -r -z --name-only --full-tree HEAD | agent-learnings prune '{"repository":"Vouchington/Vouchington"}'`. `agent-learnings overview '{"repository":"Vouchington/Vouchington"}'` counts learnings per folder.

The CLI returns JSON and accepts the same input objects as the HTTP and MCP tools. Run `agent-learnings --help` for the command list. Authenticated clients can read and mutate any repository stored in the service.

## Reference

- [HTTP API](docs/api.md) for authentication, search filters, request bodies, and errors.
- [MCP](docs/mcp.md) for client setup, tool arguments, and examples.
- When to search, write, and promote learnings: the `agent-journaling` plugin in the [`jongleberry/ratchet-stack`](https://github.com/jongleberry/ratchet-stack) marketplace. The plugins here register the MCP server only; the argument shapes ship in the MCP tool descriptions and server instructions.

## Development

`pnpm lint` runs Oxfmt, type-aware Oxlint, strict TypeScript, dependency-cruiser, Knip, the eval suite's drift check (`pnpm lint:evals`), and lockfile deduplication. `pnpm lint:no-mistakes` checks the SQL in `server/sql`, the schema, the workflows, and TypeScript with no-mistakes ([`.no-mistakes.yml`](.no-mistakes.yml)). It needs `DATABASE_URL` set to a migrated database: it first reads that schema into `server/schema-catalog.json`, a generated file that is not committed. CI runs it after the tests migrate the test database. CI also checks workflow syntax and security, committed secrets, file complexity, dependency licenses and vulnerabilities, the npm package, and the container build.

[`plugins/claude-code/evals`](plugins/claude-code/evals/README.md) measures whether the MCP tool descriptions lead an agent to call the tools correctly, with and without the descriptions. It runs Claude Code agents against mocked tools and costs about $3 a run, so CI does not run the agents; rerun them after changing a tool description or argument schema, and log the run in [its history](plugins/claude-code/evals/HISTORY.md). CI does check, through `pnpm lint:evals`, that every case has its `cases.csv` row and tags and that the README's generated results match the CSV.

Run `pnpm test` with `TEST_DATABASE_URL` pointing at a temporary PostgreSQL 18 database whose name starts with `voucha_tmp_` (for example `postgresql://user:password@127.0.0.1:5432/voucha_tmp_agent_learnings`), and `TEST_VALKEY_URL` pointing at a disposable Valkey 7 or newer instance reachable from the host (for example `redis://127.0.0.1:6379`). The Compose Valkey service publishes no host port, so start a separate one, such as `docker run --rm -p 127.0.0.1:6379:6379 valkey/valkey:8`. Tests use pgvector and fake the OpenAI boundary. CI requires 100% statements, branches, functions, and lines for every source file.

### Urgent dependency security fixes

If pnpm's release-age check blocks a security patch, start from the branch that still locks the vulnerable release. Before running `pnpm audit --fix=update`, use a clean worktree or save copies of `pnpm-lock.yaml` and `pnpm-workspace.yaml` with any existing edits. pnpm can update the lockfile and add an exact `package@version` entry to `minimumReleaseAgeExclude`. Review the diff against the advisory. If audit leaves the target advisory open or proposes unrelated fixes, restore both files from the clean starting commit or your saved copies before starting the targeted procedure below. A fixed version outside an exact direct dependency pin requires a change to `package.json`.

If a security PR already locks the fixed version, add the exact exception to `pnpm-workspace.yaml`. When applying a patch manually, add the same exception and update the dependency. Set the fixed version in `package.json` for a direct dependency. For a transitive dependency, refresh the lockfile within its parent's supported range or upgrade the parent to a release that admits the fix. In each case, verify the resolved version in `pnpm-lock.yaml` and run a fresh `pnpm install --frozen-lockfile`. Remove the exception once a frozen install passes without it.

This lockfile procedure covers source and container installs. To deliver a transitive fix to users who install the CLI with npm, publish with a dependency range that requires the fix and verify the resolved version in a fresh install of the packed CLI.

### Release

Run the Release workflow from the Actions tab and pick `patch`, `minor`, or `major`. It runs the lint and tests, bumps the version in `package.json` and both plugin manifests, pushes that commit and its tag to `main`, publishes that commit to npm with trusted publishing (no npm token), and then creates the GitHub release. Do not change `version` by hand in a pull request. If publishing or the GitHub release fails, open the run and use "Re-run failed jobs": starting a new run would bump the version again and leave a tag with nothing published.

The push uses the organization's `RELEASE_TOKEN` secret, a token whose owner must be on the bypass list of the `main` ruleset: otherwise the push is rejected because the bump commit has not passed the required checks. npm trusts `release.yml` in this repository as the package's publisher; renaming the workflow file breaks publishing until the trusted publisher on npmjs.com is updated.

## License

[MIT](LICENSE)
