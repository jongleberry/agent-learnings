# HTTP API reference

Send JSON requests to the Agent Learnings service. Every `/v1` route requires an `Authorization: Bearer <token>` header. For JSON bodies also send `Content-Type: application/json`. The token identifies the machine recorded on writes. Any authenticated machine can read or edit any learning on the service.

## Operations

| Method and route                 | Request                                                           | Success                                                              |
| -------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------- |
| `GET /health`                    | No token or body                                                  | `200`, `{"status":"ok"}`. Checks that the HTTP service responds.     |
| `POST /v1/search`                | Search object                                                     | `200`, `{results, nextCursor, ranking}`                              |
| `POST /v1/stale-paths`           | `repository`, `files`, optional `branches`                        | `200`, `{results}`: learnings with scopes that match no file         |
| `POST /v1/overview`              | `repository`, optional `branches`, `depth`                        | `200`, `{active, archived, byBranch, folders}`                       |
| `POST /v1/learnings`             | Learning input                                                    | `201`, `{learning, similar, similarity, indexing}`                   |
| `GET /v1/learnings/:id`          | Learning UUID; `?countUsage=false` counts no read                 | `200`, current learning, including archived records                  |
| `GET /v1/learnings/:id/history`  | Learning UUID                                                     | `200`, array of revision snapshots, oldest first, with current links |
| `PATCH /v1/learnings/:id`        | Complete learning input plus expected `version` and change `note` | `200`, revised learning with `indexing`                              |
| `POST /v1/learnings/:id/archive` | Expected `version`, `note`, `source`, optional `relatedId`        | `200`, archived learning                                             |
| `POST /v1/learnings/:id/links`   | `targetId`, free-text `reason`, `source`                          | `201`, `{"linked":true}`                                             |

## Search

Send a `repository` and any of the filters below. Every filter narrows the result, so a learning must pass all of them. Use the same repository identifier everywhere. Both `owner/repo` and `host/owner/repo` are accepted and lowercased. They address distinct sets of learnings. A search with only `repository` lists its active learnings.

| Filter          | Matches                                                                                                                                                                                                                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `paths`         | Learnings whose scope applies to any of these files or folders: the scope itself, a folder above it, the root `/`, a glob that matches it, or, for a requested folder, any scope under it. Globs are not allowed here.                                                                                  |
| `exactPaths`    | Learnings saved with exactly one of these scopes, globs included. `["/"]` finds the learnings for the whole repository. Not with `paths`.                                                                                                                                                               |
| `contains`      | Up to 10 literal, case-insensitive substrings of the title, description, or Markdown; every one must appear. Each needs at least 3 characters, and spaces count. `%` and `_` are literal. Use it for verbatim error text, identifiers such as `idempotency_key_mismatch`, flags, and file names.        |
| `textSearch`    | Full-text words in the title, description, and Markdown, stemmed (`retrying` matches `retries`), with web-search syntax: `"quoted phrase"`, `or`, `-excluded`. It also ranks the results.                                                                                                               |
| `branches`      | Which branches to search: an array of 1 to 20 entries, each a branch name or `null` for the default branch, or `"*"` for every branch. Default `[null]`, the default branch only. On a pull-request branch pass `[null, "<branch>"]`; to list one branch's learnings for promotion pass `["<branch>"]`. |
| `archived`      | `false` (default) searches active learnings; `true` searches archived ones.                                                                                                                                                                                                                             |
| `excludeIds`    | Up to 100 learning IDs to leave out.                                                                                                                                                                                                                                                                    |
| `since`         | Learnings saved at or after this ISO 8601 time, oldest first. An edit or archive counts as a save.                                                                                                                                                                                                      |
| `unusedSince`   | A UTC date (`YYYY-MM-DD`). Learnings with no search hit and no read on or after that day, never-used ones included.                                                                                                                                                                                     |
| `maxSearchHits` | Learnings returned by search at most this many times in all (a non-negative integer); `0` finds those never returned by search.                                                                                                                                                                         |
| `maxReads`      | Learnings fetched by id at most this many times in all (a non-negative integer).                                                                                                                                                                                                                        |

`semanticSearch` is not a filter: it ranks the filtered learnings by meaning and never removes one. It needs a running embedding worker and the configured provider's key (`OPENAI_API_KEY`, or `GEMINI_API_KEY` with `EMBEDDING_PROVIDER=gemini`), and it only ranks learnings embedded by the current model. The query text is embedded once per model: the vector is cached by the text's hash (the text is not stored), so a repeated `semanticSearch` makes no provider call. It cannot be combined with `since` or `order: "leastUsed"`.

### Order

Without `since`, results are ranked by reciprocal rank fusion of the `textSearch` and `semanticSearch` positions: each signal adds `1 / (60 + position)`. Ties, including every result of a search with neither, are broken by the most specific matching scope (the longest fixed part of a scope that matched `paths` or `exactPaths`), then the most recently saved, then ID. The response's `ranking` lists the signals that were applied. If the query cannot be embedded, `ranking` leaves out `semantic` and the search still succeeds.

`order` is `"relevance"` (default, the ranking above) or `"leastUsed"`: the fewest uses (`searchHits + reads`) first, then the oldest `lastUsedAt` with never-used learnings first, then the oldest `updatedAt`, then ID (descending). `leastUsed` cannot be combined with `since` or `semanticSearch`; `textSearch` still filters but does not rank, and `ranking` is empty. Pages and cursors work as for any other order.

A sweep, promotion, or cleanup should mark nothing used: pass `countUsage: false` in the search body and `?countUsage=false` on `GET /v1/learnings/:id`. `countUsage` (default `true`) changes no result and is not part of a cursor's filters.

A search with `countUsage: false`, `unusedSince`, `maxSearchHits`, `maxReads`, or `order: "leastUsed"` is a maintenance search for finding stale learnings to review and archive. It does not count search hits for the learnings it returns, so reviewing unused learnings does not mark them used. Unused alone is not a reason to archive: read each learning with `GET /v1/learnings/:id?countUsage=false`, so the review counts no read, and archive only what no longer applies. Pages follow live usage, so collect every page of a `leastUsed` search before reading any result: a counted read moves that learning in the order, and a later page can return it again.

### Paths

Paths are root-anchored: `/` is the whole repository, a path ending in `/` is a folder, and any other path is a file. A path without the leading `/` is read from the root, so `src/a.ts` is `/src/a.ts`. A saved scope may be a glob: `*` matches within one folder, `**` across folders, and `?` one character; `/server/sql/*.sql` and `/**/*.test.ts` are examples. A glob ending in `/` names folders. Every other character is literal, including `[` and `]`, so `/app/[id]/page.tsx` is a file. A folder search also returns a glob whose fixed part is above that folder, even when the glob matches nothing in it.

### Results and pages

```json
{ "results": [learningSummary], "nextCursor": "eyJm…" | null, "ranking": ["text", "semantic"] }
```

A result carries `id`, `repository`, `paths`, `title`, `description`, `branch`, `version`, `archived`, `createdAt`, `updatedAt`, `usage`, `matchedPaths` (the saved scopes that matched `paths` or `exactPaths`), and `links`. It has no Markdown: fetch the learnings you need with `GET /v1/learnings/:id`. Each link shows the other learning's `learningId`, `title`, the `reason`, and its `direction` (`outgoing` or `incoming`), never its content. When each of the two learnings links to the other, they appear as one entry with `direction: "mutual"` and `reasons: {outgoing, incoming}` in place of `reason`: `outgoing` is the reason this learning gave, `incoming` the other's. `GET /v1/learnings/:id` still lists both links, each with its own `fromId` and `toId`. A link may join learnings of different repositories.

`limit` (1 to 50, default 10) sets the page size. When `nextCursor` is not `null`, send it as `cursor` with the same filters for the next page; a cursor from other filters returns `400`. A later page keeps the ranking of the first, and returns `503` if that ranking used `semanticSearch` and the query can no longer be embedded. Learnings saved between pages can shift the order. Prefer a narrower search, or archiving what no longer applies, over reading many pages. To pick up what changed since you last looked, search with `since` and follow `nextCursor`.

Use an `https://` URL for a remote service; the loopback default is the only place plain HTTP is safe for the bearer token.

```sh
printf 'Authorization: Bearer %s\n' "$AGENT_LEARNINGS_TOKEN" |
  curl --fail-with-body --request POST "${AGENT_LEARNINGS_URL:-http://127.0.0.1:8787}/v1/search" \
    --header @- \
    --header 'Content-Type: application/json' \
    --data '{"repository":"example/payments","paths":["/src/payments/retry.ts"],"textSearch":"idempotency"}'
```

## Stale paths and overview

`POST /v1/stale-paths` reports active learnings with a saved scope that matches none of the files you list. It only reports; update or archive what it returns with the normal operations. The service reads no git state, so the agent sends the file list of one checkout, such as the committed tree from `git ls-tree -r -z --name-only --full-tree HEAD`: root-relative from any folder, and NUL-separated, so git never quotes a name. A `*` or `?` in a listed file is part of its name, never a glob.

```json
{
  "repository": "example/payments",
  "files": ["src/payments/retry.ts", "test/payments/retry.test.ts"],
  "branches": [null]
}
```

`files` holds 1 to 100000 repository paths. They are root-anchored like search paths (a leading `/` is optional), and name files: a trailing `/`, an empty, `.` or `..` segment, or a NUL returns `400`, as does an empty list. Every other character git allows in a name, such as `*`, `?`, a backslash or a tab, is a literal part of it, so one unusual name never rejects the list. `branches` works as in search and defaults to `[null]`, so only default-branch learnings are checked; a branch's learnings are judged against the same list, which is one checkout. A scope is live when it is `/`, a listed file, a folder with a listed file under it, or a glob that matches a listed file. This route accepts a body up to 16 MiB (100000 typical paths are about 5 MB); every other `/v1` route accepts 128 KiB.

The response is `{results}`, sorted all-stale first, then the least recently updated. Each result carries `id`, `repository`, `paths`, `title`, `description`, `branch`, `version`, `createdAt`, `updatedAt`, `usage`, `staleScopes` (the saved scopes that match no file, in saved order), and `allStale` (`true` when every saved scope is stale). A learning with only some stale scopes is included with `allStale: false`. Results are not paged.

`POST /v1/overview` counts a repository's learnings: `{repository, branches?, depth?}`, with `depth` from 1 to 10 (default 2) and `branches` as above. It returns:

```json
{
  "active": 12,
  "archived": 3,
  "byBranch": [{ "branch": null, "active": 12 }],
  "folders": [{ "folder": "/src/payments/", "count": 5 }]
}
```

Each active learning counts once in every folder one of its scopes falls in, cut to `depth` segments: a file in its parent folder, a folder in itself, a glob in the folder of its fixed part, and `/` in `/`. A learning with scopes in two folders counts in both; two scopes in one folder count once. `folders` is sorted by `count`, most first, then by folder. `archived` counts archived learnings of the chosen branches.

## Usage

Every learning in a response carries `usage`, so you can tell whether it helps:

```json
{ "searchHits": 12, "reads": 3, "lastUsedAt": "2026-12-03" }
```

- `searchHits` counts the times `POST /v1/search` returned the learning, except in a maintenance search.
- `reads` counts the times `GET /v1/learnings/:id` fetched it, except with `?countUsage=false`.
- `lastUsedAt` is the latest UTC day with either count, or `null` when it was never used.

The counts are stored in UTC daily buckets and updated with one statement per request, after the response data is read, so a response shows the totals from before that request. The `similar` suggestions in a create response, history reads, writes, and maintenance searches (see [Order](#order)) do not count. A failure to record usage is logged and does not fail the request.

## Learning input and lifecycle

A learning input supplies `repository`, `paths`, `title`, `description`, `markdown`, and `source`, and may set `branch`. `paths` holds 1 to 500 root-anchored scopes (see [Paths](#paths)); use `["/"]` for guidance that applies to the whole repository. The `description` is a short summary that search returns in place of the Markdown. The service caps the title at `LEARNING_TITLE_MAX_CHARACTERS` (default 100) and the description at `LEARNING_DESCRIPTION_MAX_CHARACTERS` (default 500), counting an emoji or accented letter as one character; a longer one returns `400`. A source requires `harness`, `model`, and `sessionId`. Add `pr`, `commit`, or `evidence` when it helps another agent verify the claim. Source fields describe where it came from. They have no effect on search eligibility. The service and its clients read no git state: the agent passes the pull request number and commit itself.

`branch` is `null` (the default) for a learning that describes the default branch, or a branch name (1 to 255 characters, case kept, with no whitespace, control characters, or the characters git forbids in a ref: `~ ^ : ? * [` and backslash) for a learning about a change not yet merged there. A branch learning may be linked to the default-branch learning it amends; do not edit or archive a default-branch learning from an unmerged branch. After the pull request merges, promote the branch learning in place: `PATCH` it with `branch: null` and `source.commit` set to the merge commit, rather than creating a duplicate. Revisions record `branch`, so history shows the promotion.

```json
{
  "repository": "example/payments",
  "paths": ["/src/payments/"],
  "title": "Reuse the idempotency key on payment retries",
  "description": "A retry with a new Idempotency-Key is rejected with 409; reuse the original key.",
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

- **Create.** The response includes the saved `learning` and active `similar` suggestions from the same repository. `similarity` is `keyword-only`, or `unavailable` when the suggestion lookup failed: suggestions come from a keyword search on the title, so a create never waits on an embedding. `indexing` is always `"pending"`: the saved version still needs a vector. It is ranked by `semanticSearch` only after a running embedding worker writes one, usually within seconds when the rate limits allow. Without a configured worker (`VALKEY_URL` and the provider's key: `OPENAI_API_KEY`, or `GEMINI_API_KEY` with `EMBEDDING_PROVIDER=gemini`) it stays pending, and if queuing failed, the worker's next sweep finds it. Until then every filter still finds it. A `201` confirms the write even if suggestions are unavailable. If the response is lost, look for the saved learning before retrying: search with `since` set to just before the request, or with `contains` holding a distinctive phrase from the title, and compare paths and guidance. Stop if a match is the learning you sent. If nothing matches, the outcome is still uncertain: retry once, and repeat the check later in the session to archive a duplicate, with the older record as `relatedId`, when both give the same guidance for the same paths.
- **Revise.** Read the current record, then send all learning fields with its `version` and a `note`. A successful edit keeps the ID, increments the version, and preserves the old snapshot. The revision is saved at once and every filter finds it. Its old vector is dropped, so `indexing` is `"pending"` until the embedding worker writes the new one.
- **Archive.** Supply the current version and a reason in `note`. Set `relatedId` to the learning you kept when retiring a duplicate or replacing obsolete guidance. The archive and its optional link are saved together. Archived records leave normal search immediately and remain readable by ID.
- **Link.** Link two distinct IDs with a reason explaining how they relate. The relationship is visible from either record, with directional `fromId` and `toId`. A second link in the same direction returns `404`, as does a missing endpoint. Fetch the records before retrying a link when its outcome is unclear.

## Errors and recovery

| Status       | What to do                                                                                                                                                                                                  |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`        | Check the UUIDs, JSON, and field names. Validation failures can include `issues` with field paths and messages.                                                                                             |
| `401`        | Verify that the bearer token is present and current.                                                                                                                                                        |
| `404`        | Check the route or ID. For links, also check whether the pair is already linked in that direction.                                                                                                          |
| `409`        | Read the current learning and any related ID before retrying an update or archive. A stale version, archived record, or missing record can produce this response.                                           |
| `413`, `415` | Reduce the request body or use `application/json`.                                                                                                                                                          |
| `500`, `503` | Check the service. For a search, start again without `semanticSearch` and without `cursor`; a cursor only continues the search that issued it. For a write with an uncertain outcome, read or search first. |

See the [MCP reference](mcp.md) for equivalent tool calls.
