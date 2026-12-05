# Write tool examples

MCP tool names may carry a client prefix. Successful results are under `structuredContent.result`. The CLI takes the inner JSON as a positional argument. The full contracts are in the repository's [HTTP API](https://github.com/jongleberry/agent-learnings/blob/main/docs/api.md) and [MCP](https://github.com/jongleberry/agent-learnings/blob/main/docs/mcp.md) docs, which an installed plugin does not include.

## Add

```json
{
  "input": {
    "repository": "example/payments",
    "paths": ["/test/payments/"],
    "title": "Sharded payment tests fail with ECONNRESET: two suites share port 8080",
    "description": "retry.test.ts and server.test.ts both bind 8080 under --shard; set PORT=0 or shard them apart.",
    "markdown": "Applies when `pnpm test` runs sharded. Both files bind port 8080. Set `PORT=0` or put them in separate shards. Evidence: PR 41.",
    "source": {
      "harness": "claude-code",
      "model": "opus",
      "sessionId": "sess-1",
      "pr": 41,
      "evidence": "ECONNRESET 127.0.0.1:8080 only under --shard"
    }
  }
}
```

The result is `{learning, similar, similarity}`. Read each `similar` entry before deciding to keep your new learning.

## Branch learning

On an unmerged branch, add with `"branch": "<branch>"` and `source.pr`, `source.commit`, then `link` it to the default-branch learning it amends. `promoting-learnings` promotes it after the merge.

## Update

Read the current version with `get` first. The update takes the complete learning plus `version` and `note`: `{id, input: {repository, paths, title, description, markdown, source, branch, version, note}}`. Keep the fields you want to keep.

## Archive a duplicate

Archive the newer or weaker record. `relatedId` is the learning you keep.

```json
{
  "id": "018f164f-2e8e-7fff-b000-000000000001",
  "input": {
    "version": 1,
    "note": "Duplicate of the shared-port learning, which already covers these files.",
    "relatedId": "018f164f-2e8e-7fff-b000-000000000002",
    "source": { "harness": "claude-code", "model": "opus", "sessionId": "sess-1" }
  }
}
```

## Review unused learnings

Search for learnings with no use since a date, least used first, and follow `nextCursor` to the last page first. This search counts no search hits. Only then `get` each result (a read moves a learning in this order, so reading between pages can repeat it) and archive only what no longer applies.

```json
{
  "input": {
    "repository": "example/payments",
    "unusedSince": "2026-09-01",
    "order": "leastUsed",
    "limit": 20
  }
}
```

## Link two related learnings

If the other record covers a separate cause, such as a timeout setting that interacts with retries, keep both: `link` with `{id, input: {targetId, reason, source}}`. Use `history` with `{id}` to see how a disputed learning changed.

## Clean up stale paths

`prune` reads the checkout's file list from stdin and reports; it never archives. The MCP tool `stale_paths` takes the same list in the input.

```sh
git ls-tree -r -z --name-only --full-tree HEAD | agent-learnings prune '{"repository":"example/payments"}'
```

```json
{
  "input": {
    "repository": "example/payments",
    "files": ["src/payments/retry.ts", "test/payments/retry.test.ts"]
  }
}
```

Each result has `staleScopes` and `allStale`: an all-stale learning's paths match no file, a partly stale one needs only those scopes updated. It checks the default branch unless you pass `branches`. `overview` with `{input: {repository, depth?}}` returns `active`, `archived`, `byBranch`, and `folders`, the count of learnings in each folder.
