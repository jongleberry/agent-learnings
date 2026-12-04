# Search and tool examples

MCP tool names may carry a client prefix. Successful results are under `structuredContent.result`. The CLI takes the inner JSON as a positional argument and reads the URL and token from `AGENT_LEARNINGS_URL` and `AGENT_LEARNINGS_TOKEN`. Prefer MCP when connected; the CLI is the fallback. The full contracts are in the repository's [HTTP API](https://github.com/jongleberry/agent-learnings/blob/main/docs/api.md) and [MCP](https://github.com/jongleberry/agent-learnings/blob/main/docs/mcp.md) docs, which an installed plugin does not include.

## Plan

```json
{
  "input": {
    "repository": "example/payments",
    "semanticSearch": "retry payments after the provider times out",
    "paths": ["/src/payments/"]
  }
}
```

Omit `paths` in a follow-up call for broader results. Read a candidate in full with `get` and `{"id": "..."}`.

## Symptom

```json
{
  "input": { "repository": "example/payments", "contains": ["idempotency_key_mismatch"] }
}
```

Use `textSearch` instead when you have words rather than verbatim text, for example `"idempotency key retry"`.

## Review a diff

```sh
agent-learnings search '{"repository":"example/payments","limit":50}' --changed --base origin/main
```

Use the PR's real base ref. `--changed` without `--base` compares tracked working changes to `HEAD`.

A request takes at most 500 paths and 128 KiB. For a larger diff, pass the file list explicitly in batches, omit `--changed`, and deduplicate the results by `id`. Split a batch again if it returns HTTP 413.

```json
{
  "input": {
    "repository": "example/payments",
    "paths": ["/src/payments/retry.ts", "/test/payments/retry.test.ts"],
    "limit": 50
  }
}
```

When `nextCursor` is not `null`, pass it as `cursor` with the same filters for the next page. Report it if you stop before the last page.

## What changed

To pick up learnings saved since you last looked, search with `since` (an ISO 8601 time) and follow `nextCursor`; results come oldest first.

```json
{
  "input": { "repository": "example/payments", "since": "2026-12-01T00:00:00Z", "limit": 50 }
}
```
