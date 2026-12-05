# Promote tool examples

MCP tool names may carry a client prefix. Successful results are under `structuredContent.result`. The CLI takes the inner JSON as a positional argument.

## List a branch's learnings

```json
{ "input": { "repository": "example/payments", "branches": ["fix/retry-key"] } }
```

## Promote in place

Read the current version with `get`, then send the complete learning with `branch: null`, the merge commit, and the PR number. The ID stays.

```json
{
  "id": "018f164f-2e8e-7fff-b000-000000000001",
  "input": {
    "repository": "example/payments",
    "paths": ["/src/payments/"],
    "title": "Retries double-charge when the key changes",
    "description": "charge() hashes the whole body; pass requestedAt unchanged.",
    "markdown": "charge() hashes the whole request body, so a refreshed requestedAt makes a new key.",
    "branch": null,
    "version": 1,
    "note": "Promoted after #42 merged as 3f2a9c1",
    "source": {
      "harness": "claude-code",
      "model": "opus",
      "sessionId": "sess-2",
      "pr": 42,
      "commit": "3f2a9c1d4e5b6a7f8091a2b3c4d5e6f708192a3b"
    }
  }
}
```

## Archive a closed or superseded one

```json
{
  "id": "018f164f-2e8e-7fff-b000-000000000001",
  "input": {
    "version": 1,
    "note": "PR #42 closed unmerged, so this change never reached the default branch.",
    "source": { "harness": "claude-code", "model": "opus", "sessionId": "sess-2", "pr": 42 }
  }
}
```

When it amends a default-branch learning, update that learning first, then archive this one with `relatedId` set to it.
