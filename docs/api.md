# HTTP API reference

Send JSON requests to the Agent Learnings service. Every `/v1` route requires an `Authorization: Bearer <token>` header. For JSON bodies also send `Content-Type: application/json`. The token identifies the machine recorded on writes. Any authenticated machine can read or edit any learning on the service.

## Operations

| Method and route                 | Request                                                           | Success                                                              |
| -------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------- |
| `GET /health`                    | No token or body                                                  | `200`, `{"status":"ok"}`. Checks that the HTTP service responds.     |
| `POST /v1/search`                | Search object                                                     | `200`, `{results, mode}`                                             |
| `POST /v1/learnings`             | Learning input                                                    | `201`, `{learning, similar, similarity, indexing}`                   |
| `GET /v1/learnings/:id`          | Learning UUID                                                     | `200`, current learning, including archived records                  |
| `GET /v1/learnings/:id/history`  | Learning UUID                                                     | `200`, array of revision snapshots, oldest first, with current links |
| `PATCH /v1/learnings/:id`        | Complete learning input plus expected `version` and change `note` | `200`, revised learning with `indexing`                              |
| `POST /v1/learnings/:id/archive` | Expected `version`, `note`, `source`, optional `relatedId`        | `200`, archived learning                                             |
| `POST /v1/learnings/:id/links`   | `targetId`, free-text `reason`, `source`                          | `201`, `{"linked":true}`                                             |

## Search

Send a `repository` and a `mode`. Use the same repository identifier everywhere. Both `owner/repo` and `host/owner/repo` are accepted and lowercased. They address distinct sets of learnings.

| Mode       | Input                                              | Behavior                                                                                                                                                                                                                                          |
| ---------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `path`     | Nonempty `paths`                                   | Find all applicable active learnings within the result limit.                                                                                                                                                                                     |
| `text`     | `query` and optional `paths`                       | Search terms in the title and Markdown.                                                                                                                                                                                                           |
| `exact`    | `query` of at least 3 characters, optional `paths` | Match the query as a literal, case-insensitive substring of the title or Markdown. Wildcard characters such as `%` and `_` are literal. A title match ranks above a Markdown-only match, then more matched paths, then the most recently updated. |
| `semantic` | `query` and optional `paths`                       | Rank by similarity among indexed active learnings whose vector the current embedding model made. Returns `503` when the query cannot be embedded.                                                                                                 |
| `hybrid`   | `query` and optional `paths`                       | Combine path, keyword, and vector signals. If the query cannot be embedded, the response reports the fallback `mode: "text"`. Use a separate path search when you need every applicable lesson.                                                   |

Use `exact` for verbatim text that stemming and tokenizing would split or miss: an error message, an identifier such as `idempotency_key_mismatch`, a flag such as `--shard`, or a file name. Use `text` for topic words, which are stemmed (`retrying` matches `retries`). An `exact` query shorter than 3 characters is rejected with `400`, because it would match nearly every learning.

An exact repo-relative Git path matches a file. A path ending in `/` matches descendants in either the saved scope or the search filter. A nonempty search path list constrains every mode to matching paths and repository-wide learnings. Each learning appears at most once. `matchedPaths` lists the **saved** scopes that matched, so it is empty for repository-wide learnings and for queries without a path filter. Optional `limit` caps results. Optional `excludeId` removes one learning from the result. See the [request schemas](../shared/contracts.mts) for validation limits.

Use an `https://` URL for a remote service; the loopback default is the only place plain HTTP is safe for the bearer token.

```sh
printf 'Authorization: Bearer %s\n' "$AGENT_LEARNINGS_TOKEN" |
  curl --fail-with-body --request POST "${AGENT_LEARNINGS_URL:-http://127.0.0.1:8787}/v1/search" \
    --header @- \
    --header 'Content-Type: application/json' \
    --data '{"repository":"example/payments","mode":"path","paths":["src/payments/retry.ts"]}'
```

## Usage

Every learning in a response carries `usage`, so you can tell whether it helps:

```json
{ "searchHits": 12, "reads": 3, "lastUsedAt": "2026-12-03" }
```

- `searchHits` counts the times `POST /v1/search` returned the learning, in any mode.
- `reads` counts the times `GET /v1/learnings/:id` fetched it.
- `lastUsedAt` is the latest UTC day with either count, or `null` when it was never used.

The counts are stored in UTC daily buckets and updated with one statement per request, after the response data is read, so a response shows the totals from before that request. The `similar` suggestions in a create response, history reads, and writes do not count. A failure to record usage is logged and does not fail the request.

## Learning input and lifecycle

A learning input supplies `repository`, `paths`, `title`, `markdown`, and `source`. Use `paths: []` for guidance that applies to the whole repository. A source requires `harness`, `model`, and `sessionId`. Add `branch`, `pr`, `commit`, or `evidence` when it helps another agent verify the claim. Source fields describe where it came from. They have no effect on search eligibility.

```json
{
  "repository": "example/payments",
  "paths": ["src/payments/"],
  "title": "Reuse the idempotency key on payment retries",
  "markdown": "Retries must reuse the original key so the provider can recognize the same operation.",
  "source": {
    "harness": "codex",
    "model": "sol",
    "sessionId": "review-42",
    "pr": 42,
    "evidence": "https://github.com/example/payments/pull/42"
  }
}
```

- **Create.** The response includes the saved `learning` and active `similar` suggestions from the same repository. `similarity` is `keyword-only`, or `unavailable` when the suggestion lookup failed: suggestions come from a keyword search on the title, so a create never waits on an embedding. `indexing` is always `"pending"`: the saved version still needs a vector. It becomes eligible for `semantic` search, and the semantic part of `hybrid` search, only after a running embedding worker writes one, usually within seconds when the rate limits allow. Without a configured worker (`VALKEY_URL` and `OPENAI_API_KEY`) it stays pending, and if queuing failed, the worker's next sweep finds it. Until then it is found by path and keyword search. A `201` confirms the write even if suggestions are unavailable. If the response is lost, look for the saved learning before retrying: run a `text` search, without `paths`, using a few distinctive plain words from the title (not the whole title, since characters such as `-` change the query's meaning), and compare paths and guidance. A `path` search can also find it, including a repository-wide one, but ranking and `limit` can push it off the page. Stop if a match is the learning you sent. If nothing matches, the outcome is still uncertain: retry once, and repeat the check later in the session to archive a duplicate, with the older record as `relatedId`, when both give the same guidance for the same paths.
- **Revise.** Read the current record, then send all learning fields with its `version` and a `note`. A successful edit keeps the ID, increments the version, and preserves the old snapshot. The revision is saved at once and eligible for path and keyword search. Its old vector is dropped, so `indexing` is `"pending"` until the embedding worker writes the new one.
- **Archive.** Supply the current version and a reason in `note`. Set `relatedId` to the learning you kept when retiring a duplicate or replacing obsolete guidance. The archive and its optional link are saved together. Archived records leave normal search immediately and remain readable by ID.
- **Link.** Link two distinct IDs with a reason explaining how they relate. The relationship is visible from either record, with directional `fromId` and `toId`. A second link in the same direction returns `404`, as does a missing endpoint. Fetch the records before retrying a link when its outcome is unclear.

## Errors and recovery

| Status       | What to do                                                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`        | Check the UUIDs, JSON, and field names. Validation failures can include `issues` with field paths and messages.                                                   |
| `401`        | Verify that the bearer token is present and current.                                                                                                              |
| `404`        | Check the route or ID. For links, also check whether the pair is already linked in that direction.                                                                |
| `409`        | Read the current learning and any related ID before retrying an update or archive. A stale version, archived record, or missing record can produce this response. |
| `413`, `415` | Reduce the request body or use `application/json`.                                                                                                                |
| `500`, `503` | Check the service. For semantic search, retry in `text` or `path` mode. For a write with an uncertain outcome, read or search first.                              |

See the [MCP reference](mcp.md) for equivalent tool calls.
