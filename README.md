# Agent Learnings

Share repository lessons between coding agents. Search before planning or reviewing, and save verified gotchas with the files they apply to and the evidence behind them.

Agent Learnings runs locally or in the cloud. It includes a REST API, a CLI, a stdio MCP server, and Claude Code and Codex plugins. It requires Node.js 22.18 or newer and PostgreSQL 18 or newer with pgvector.

## Run locally

Start PostgreSQL, compile the service, and provision a machine token.

```sh
docker compose up -d --wait db
corepack enable
pnpm install --frozen-lockfile
pnpm build
export DATABASE_URL=postgresql://agent_learnings:agent_learnings@127.0.0.1:55432/agent_learnings
pnpm start migrate
pnpm --silent start token my-machine
pnpm start
```

Save the value printed by the token command as `AGENT_LEARNINGS_TOKEN` in your shell or MCP client's environment. Each machine can use its own token. Running the command again with the same machine name replaces the previous token. The service defaults to `127.0.0.1:8787`. Set `AGENT_LEARNINGS_URL` when clients use another address.

To run the app in Docker as well, use `docker compose run --rm app node dist/server.js migrate` and `docker compose run --rm app node dist/server.js token my-machine`, then `docker compose up -d app`. Keep the default loopback binding for local use. For remote access, use TLS and set a private `DATABASE_URL` for the app. Run migrations before starting a fresh deployment.

Set `OPENAI_API_KEY` on the server to enable semantic search. The server sends the learning title and Markdown for indexing, and the query text for semantic search, to OpenAI. File and keyword search work without a key. If indexing a revision fails, run `pnpm start reindex` with the key set to index up to 50 pending revisions per invocation.

## Use the CLI and MCP

Install the CLI with `npm install --global agent-learnings` when available on npm. From a source checkout, use `node dist/cli.js` or install the package locally with `npm install --global .` after building.

```sh
agent-learnings search '{"repository":"Vouchington/Vouchington","mode":"path","paths":["src/payments/charge.ts"]}'
agent-learnings search '{"repository":"Vouchington/Vouchington","mode":"path"}' --changed --base origin/main
agent-learnings add '{"repository":"Vouchington/Vouchington","paths":["src/payments/"],"title":"Keep retries idempotent","markdown":"Reuse the existing idempotency key when retrying a charge.","source":{"harness":"codex","model":"sol","sessionId":"review-123","pr":123}}'
```

Upload or install the matching plugin directory from [plugins](plugins/) in your client, with `agent-learnings` on its PATH. Alternatively, register `agent-learnings mcp` as a stdio MCP server and provide the API URL and token through its environment.

The CLI returns JSON and accepts the same input objects as the HTTP and MCP tools. Run `agent-learnings --help` for the command list. Authenticated clients can read and mutate any repository stored in the service.

## HTTP API

All `/v1` requests use `Authorization: Bearer <token>`. Request bodies are JSON.

| Method and path                  | Body or result                                                                                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/learnings`             | Create with `repository`, `paths`, `title`, `markdown`, and `source`. Returns the learning and similar active results from the same repository. |
| `GET /v1/learnings/:id`          | Current revision, including archived learnings, and links in either direction.                                                                  |
| `GET /v1/learnings/:id/history`  | Revision snapshots in chronological order.                                                                                                      |
| `PATCH /v1/learnings/:id`        | Create fields plus the expected `version` and a change `note`.                                                                                  |
| `POST /v1/learnings/:id/archive` | Expected `version`, `note`, `source`, and optional `relatedId`. Archives the learning and records the link together.                            |
| `POST /v1/learnings/:id/links`   | `targetId`, free-text `reason`, and `source`.                                                                                                   |
| `POST /v1/search`                | `repository`, `mode` (`path`, `text`, `semantic`, or `hybrid`), and optional `paths`, `query`, and `limit`.                                     |

Supply repo-relative Git paths. A trailing `/` matches descendants of that directory. An empty path list on a learning makes it repository-wide. Search returns each learning once and includes matching scopes. Archived learnings are still available by ID and through links.

Always search before writing. Treat returned similar learnings as suggestions. If you find a duplicate, archive it with a note and link to the learning you kept. Use a new revision for corrections and links for distinct lessons that belong together.

Every write records the machine associated with the token. Its `source` requires `harness`, `model`, and `sessionId`, with optional `branch`, `pr`, `commit`, and `evidence`. A PR or branch in the source describes where the learning came from.

## Development

`pnpm lint` runs Oxfmt, type-aware Oxlint, strict TypeScript, dependency-cruiser, Knip, and lockfile deduplication. CI also checks workflow syntax and security, committed secrets, file complexity, dependency licenses and vulnerabilities, the npm package, and the container build.

Run `pnpm test` with `TEST_DATABASE_URL` pointing at a temporary PostgreSQL 18 database whose name starts with `voucha_tmp_`. Tests use pgvector and fake the OpenAI boundary. CI requires 100% statements, branches, functions, and lines for every source file.

pnpm 11's default release-age policy makes `pnpm install --frozen-lockfile` refuse lockfile entries published less than 24 hours ago. When resolving new versions, it falls back to a younger release only if no version in the range is a day old. To ship an urgent security fix sooner in source and container installs, add the fixed `package@version` to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`. For a direct dependency, set that exact version in `package.json`. For a transitive one, refresh the lockfile within the parent's range, or upgrade the parent to a release that allows the fix; do not use overrides. Confirm that `pnpm-lock.yaml` resolves that version and that a fresh `pnpm install --frozen-lockfile` passes. A global npm install of the CLI resolves dependencies on its own, so it gets the fix only from a published release whose dependency ranges require it. Remove the exception once the release is a day old.

## License

[MIT](LICENSE)
