# Search and tool examples

MCP tool names may carry a client prefix. Successful results are under `structuredContent.result`. The CLI takes the inner JSON as a positional argument and reads the URL and token from `AGENT_LEARNINGS_URL` and `AGENT_LEARNINGS_TOKEN`. Prefer MCP when connected; the CLI is the fallback. The full contracts are in the repository's [HTTP API](https://github.com/jongleberry/agent-learnings/blob/main/docs/api.md) and [MCP](https://github.com/jongleberry/agent-learnings/blob/main/docs/mcp.md) docs, which an installed plugin does not include.

## Plan

```json
{
  "input": {
    "repository": "example/payments",
    "mode": "hybrid",
    "query": "retry payments after the provider times out",
    "paths": ["src/payments/"]
  }
}
```

Omit `paths` in a follow-up call for broader results. Read a candidate in full with `get` and `{"id": "..."}`.

## Symptom

```json
{
  "input": { "repository": "example/payments", "mode": "text", "query": "idempotency key" }
}
```

## Review a diff

```sh
agent-learnings search '{"repository":"example/payments","mode":"path","limit":50}' --changed --base origin/main
```

Use the PR's real base ref. `--changed` without `--base` compares tracked working changes to `HEAD`.

Search has no pagination, and a request takes at most 500 paths and 128 KiB. For a large diff:

1. Pass the file list explicitly in batches with `limit: 50`, and omit `--changed`.
2. Split a batch again if it returns HTTP 413 or exactly 50 results.
3. If one path still returns 50 results, report that coverage is incomplete.
4. Deduplicate the results by `id`.

```json
{
  "input": {
    "repository": "example/payments",
    "mode": "path",
    "paths": ["src/payments/retry.ts", "test/payments/retry.test.ts"],
    "limit": 50
  }
}
```
