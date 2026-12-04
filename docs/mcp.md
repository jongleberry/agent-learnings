# MCP reference

Agent Learnings runs as a local stdio server. It forwards calls to the [HTTP API](api.md) using the machine token from its environment. Install the Claude Code or Codex plugin, or register `agent-learnings mcp` as a stdio command in your client. Make sure `agent-learnings` is on the client's PATH. From a built checkout you can instead run `node /absolute/path/to/dist/client/cli.mjs mcp`.

Configure `AGENT_LEARNINGS_TOKEN` in the launch environment and set `AGENT_LEARNINGS_URL` if the service is away from the default local address. Use an `https://` URL for any remote service, because the token travels with every request; plain `http://` is only for the loopback default. Use the client's secret configuration for the token.

## Tools

All successful tools return the HTTP response body under `structuredContent.result` and include a JSON text copy in `content`. Tool failures set `isError: true` and provide text. MCP clients may add a namespace to the tool names shown here.

| Tool      | Arguments                                                                  | Result under `structuredContent.result`     |
| --------- | -------------------------------------------------------------------------- | ------------------------------------------- |
| `search`  | `{input: {repository, mode, paths?, query?, limit?, excludeId?}}`          | `{results, mode}`                           |
| `get`     | `{id}`                                                                     | Current learning                            |
| `history` | `{id}`                                                                     | Array of revisions, oldest first            |
| `add`     | `{input: {repository, paths, title, markdown, source}}`                    | `{learning, similar, similarity, indexing}` |
| `update`  | `{id, input: {repository, paths, title, markdown, source, version, note}}` | Revised learning with `indexing`            |
| `archive` | `{id, input: {version, note, source, relatedId?}}`                         | Archived learning                           |
| `link`    | `{id, input: {targetId, reason, source}}`                                  | `{linked: true}`                            |

Every learning an MCP tool returns includes `usage: {searchHits, reads, lastUsedAt}`. The `search` tool counts the learnings it returns and `get` counts a read; the `similar` list from `add`, `history`, and writes do not count. See [usage](api.md#usage).

The [HTTP reference](api.md) defines each input and the search and versioning behavior. The `input` wrapper belongs to MCP. The underlying HTTP endpoint and CLI take the object directly.

## Search a diff

Call `search` with repo-relative paths from the diff. Include both sides of a rename when either could have a saved lesson.

```json
{
  "input": {
    "repository": "example/payments",
    "paths": ["src/payments/retry.ts", "test/payments/retry.test.ts"],
    "mode": "path",
    "limit": 50
  }
}
```

`limit` defaults to 10 and accepts at most 50, and search has no pagination. A search that returns `limit` results may be incomplete: split its paths into smaller searches. Each request also accepts at most 500 paths and a 128 KiB body.

When planning with approximate paths, use directory strings with a trailing `/`. Use `hybrid` with a task description to rank topical matches, and `exact` (at least 3 characters) for verbatim error text, identifiers, flags, and file names that `text` would stem or split, and check the returned `mode` so a keyword fallback does not look like a semantic search.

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

If a mutation has a stale version, call `get` again and reassess the change. If no mutation result arrives, read the current learning by ID. For an `add` whose response was lost, look for the saved learning before retrying: run a `text` search, without `paths`, using a few distinctive plain words from the title (not the whole title, since characters such as `-` change the query's meaning), and compare paths and guidance. A `path` search can also find it, including a repository-wide one, but ranking and `limit` can push it off the page. Stop if a match is the learning you sent. If nothing matches, the outcome is still uncertain: retry once, and repeat the check later in the session to archive a duplicate, with the older record as `relatedId`, when both give the same guidance for the same paths. `indexing: "pending"` on `add` and `update` means the saved version still needs a vector. The learning is found by path and keyword search at once, and by semantic search once a running embedding worker has embedded it. Without a configured worker it stays pending.

For when to search, create, revise, link, or archive, see the [`using-learnings`](../plugins/codex/skills/using-learnings/SKILL.md) and [`writing-learnings`](../plugins/codex/skills/writing-learnings/SKILL.md) plugin skills.
