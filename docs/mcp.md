# MCP reference

Agent Learnings runs as a local stdio server. It forwards calls to the [HTTP API](api.md) using the machine token from its environment. Install the Claude Code or Codex plugin, or register `agent-learnings mcp` as a stdio command in your client. Make sure `agent-learnings` is on the client's PATH. From a built checkout you can instead run `node /absolute/path/to/dist/client/cli.mjs mcp`.

Configure `AGENT_LEARNINGS_TOKEN` in the launch environment and set `AGENT_LEARNINGS_URL` if the service is away from the default local address. Use an `https://` URL for any remote service, because the token travels with every request; plain `http://` is only for the loopback default. Use the client's secret configuration for the token.

## Tools

The server sends instructions on connect, and each tool and schema field carries a description, so a client sees the argument shapes and semantics (paths, branches, filters, versions, `source`) without this page.

All successful tools return the HTTP response body under `structuredContent.result` and include a JSON text copy in `content`. Tool failures set `isError: true` and provide text. MCP clients may add a namespace to the tool names shown here.

| Tool          | Arguments                                                                                                                                                                                          | Result under `structuredContent.result`                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `search`      | `{input: {repository, paths?, exactPaths?, contains?, textSearch?, semanticSearch?, branches?, archived?, excludeIds?, since?, unusedSince?, maxSearchHits?, maxReads?, order?, cursor?, limit?}}` | `{results, nextCursor, ranking}`                         |
| `stale_paths` | `{input: {repository, files, branches?}}`                                                                                                                                                          | `{results}`: learnings with `staleScopes` and `allStale` |
| `overview`    | `{input: {repository, branches?, depth?}}`                                                                                                                                                         | `{active, archived, byBranch, folders}`                  |
| `get`         | `{id}`                                                                                                                                                                                             | Current learning                                         |
| `history`     | `{id}`                                                                                                                                                                                             | Array of revisions, oldest first                         |
| `add`         | `{input: {repository, paths, title, description, markdown, source, branch?}}`                                                                                                                      | `{learning, similar, similarity, indexing}`              |
| `update`      | `{id, input: {repository, paths, title, description, markdown, source, branch?, version, note}}`                                                                                                   | Revised learning with `indexing`                         |
| `archive`     | `{id, input: {version, note, source, relatedId?}}`                                                                                                                                                 | Archived learning                                        |
| `link`        | `{id, input: {targetId, reason, source}}`                                                                                                                                                          | `{linked: true}`                                         |

Every learning or search result an MCP tool returns includes `usage: {searchHits, reads, lastUsedAt}`. The `search` tool counts the learnings it returns (except a maintenance search with a usage filter or `order: "leastUsed"`) and `get` counts a read; the `similar` list from `add`, `history`, and writes do not count. See [usage](api.md#usage).

The [HTTP reference](api.md) defines each input and the search and versioning behavior. The `input` wrapper belongs to MCP. The underlying HTTP endpoint and CLI take the object directly.

## Search a diff

The service and its clients read no git state, so the agent passes the paths it wants learnings for. To review a diff, call `search` with the changed files you are reviewing. A path without a leading `/` is read from the repository root, so paths from your own `git diff --name-only` work as they are. Include both sides of a rename when either could have a saved lesson.

```json
{
  "input": {
    "repository": "example/payments",
    "paths": ["/src/payments/retry.ts", "/test/payments/retry.test.ts"],
    "limit": 50
  }
}
```

Search covers the default branch unless `branches` says otherwise: on a pull-request branch pass `"branches": [null, "<branch>"]`, and `["<branch>"]` lists one branch's learnings for promotion. Each result's `branch` says where it applies.

Results carry each learning's `description`, not its Markdown: `get` the ones that apply. `limit` defaults to 10 and accepts at most 50. When `nextCursor` is not `null`, more learnings match; prefer narrowing the search (a `textSearch`, a `contains`, fewer paths) over paging, and pass `nextCursor` as `cursor` with the same filters when you need the next page. Each request accepts at most 500 paths and a 128 KiB body.

When planning with approximate paths, use folders with a trailing `/`. Add `semanticSearch` with a task description to rank topical matches by meaning, `textSearch` to require words, and `contains` (at least 3 characters each) for verbatim error text, identifiers, flags, and file names that full-text search would stem or split. Check the returned `ranking`: without `semantic` in it, the order does not reflect meaning.

## Clean up stale paths

The agent runs git, so pass the checkout's file list to `stale_paths`; it reports learnings whose paths match no file and never archives. From a shell, the CLI reads the list from stdin: `git ls-tree -r -z --name-only --full-tree HEAD | agent-learnings prune '{"repository":"example/payments"}'`. The list holds up to 100000 files. See [stale paths and overview](api.md#stale-paths-and-overview).

```json
{ "input": { "repository": "example/payments", "files": ["src/payments/retry.ts", "README.md"] } }
```

`overview` counts learnings per folder (`{input: {repository, depth?}}`) to show where they concentrate.

## Archive a duplicate

Read both learnings and use the current version of the one you are retiring. The example archives the outer `id` and links it to the surviving `relatedId`.

```json
{
  "id": "018f164f-2e8e-7fff-b000-000000000001",
  "input": {
    "version": 2,
    "note": "Duplicate of the verified retry guidance, which covers these files.",
    "relatedId": "018f164f-2e8e-7fff-b000-000000000002",
    "source": {
      "harness": "codex",
      "model": "sol",
      "sessionId": "review-42",
      "pr": 42
    }
  }
}
```

If a mutation has a stale version, call `get` again and reassess the change. If no mutation result arrives, read the current learning by ID. For an `add` whose response was lost, look for the saved learning before retrying: search with `since` set to just before the call, or with `contains` holding a distinctive phrase from the title, and compare paths and guidance. Stop if a match is the learning you sent. If nothing matches, the outcome is still uncertain: retry once, and repeat the check later in the session to archive a duplicate, with the older record as `relatedId`, when both give the same guidance for the same paths. `indexing: "pending"` on `add` and `update` means the saved version still needs a vector. Every filter finds the learning at once, and `semanticSearch` ranks it once a running embedding worker has embedded it. Without a configured worker it stays pending.

For when to search, create, revise, link, or archive, see the `agent-journaling` plugin in the [`ratchet-stack`](https://github.com/jongleberry/ratchet-stack) marketplace. This repository's plugins register the MCP server only.
