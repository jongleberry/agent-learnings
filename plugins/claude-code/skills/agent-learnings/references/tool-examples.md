# Tool examples

The arguments below are for MCP. The tool names may be prefixed by the client. Successful results appear in `structuredContent.result`. The CLI uses the inner JSON as a positional argument and gets its API URL and token from the environment.

## Look up lessons

For a review, pass the diff's file list to `search` with `limit: 50`, the maximum. Each request accepts at most 500 paths and a 128 KiB body, so split a long file list into batches that fit both, and split a batch again if it returns HTTP 413. Pass each batch explicitly and omit `--changed` on CLI calls. A batch that returns 50 results may be truncated, because search has no pagination: split it into smaller path lists and search again. If a single-path search still returns 50, report that coverage is incomplete. Deduplicate the complete results by ID.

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

For a plan, use `mode: "hybrid"` with a phrase like `"retry payments after the provider times out"` in `query`. Add `paths: ["src/payments/"]` when you know the area. Omit the paths in a follow-up call to look for broader lessons. Call `get` with `{"id":"..."}` to read a candidate in full.

```sh
agent-learnings search '{"repository":"example/payments","mode":"path","limit":50}' --changed --base origin/main
agent-learnings search '{"repository":"example/payments","mode":"text","query":"idempotency key"}'
```

Use the actual PR base ref instead of `origin/main` when reviewing against another branch. `--changed` without a base compares your tracked working changes to `HEAD`. For a diff with no changed paths, skip the path-only call and search by the task if relevant.

## Write or retire a lesson

Call `add` with `{input: {repository, paths, title, markdown, source}}`. The Markdown should tell the next agent when the lesson applies, what to do, and why. For `update`, pass `{id, input: {repository, paths, title, markdown, source, version, note}}`. Read the current version first, and preserve fields that you intend to keep because updates take the complete learning.

If `add` returns a potential duplicate, read both records and compare their claims, applicability, and evidence. For example, if both state that payment retries must reuse the same key and the existing record already covers the same files, keep the existing record. Archive your new duplicate like this, substituting the real IDs and version.

```json
{
  "id": "018f164f-2e8e-7fff-b000-000000000001",
  "input": {
    "version": 1,
    "note": "Duplicate of the payment retry lesson, which already covers these files.",
    "relatedId": "018f164f-2e8e-7fff-b000-000000000002",
    "source": {
      "harness": "codex",
      "model": "sol",
      "sessionId": "review-42"
    }
  }
}
```

If the other record instead explains how a separate timeout setting interacts with retries, keep both and use `link` with `{id, input: {targetId, reason, source}}`. Use `history` with `{id}` if you need to see how a disputed lesson changed. If a write times out, use `get` to check a known ID. If an `add` returns no ID, look for the saved learning before retrying: run a `text` search, without `paths`, using a few distinctive plain words from the title (not the whole title, since characters such as `-` change the query's meaning), and compare paths and guidance. A `path` search can help for a scoped learning, but it cannot find a repository-wide one. Stop if a match is the learning you sent. If nothing matches, the outcome is still uncertain: retry once, and repeat the check later in the session to archive a duplicate, with the older record as `relatedId`, when both give the same guidance for the same paths.
