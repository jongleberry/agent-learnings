# Eval history

Newest first.

## 2026-12-05: stale-update grader checks paths, not run

- Agent model, judge model, attempts, cost: none, no run was made.
- Grader: `behavior-update-stale/updated` now also requires the update's `paths` to name `/src/boot/`, `/src/boot/load-flags.ts`, or a glob under `/src/boot/` that matches the file (such as `/src/boot/*.ts`). An update that corrected the text but kept the old `/src/config/` scope passed before, and a path search on the moved file would still miss the learning. Not comparable with an earlier result for this case; none exists.
- `cases.csv`: the `behavior-update-stale` row names the path check. The `behavior-search-before-plan` row says `semanticSearch` and `paths` instead of the removed hybrid mode; its graders are unchanged.
- The heading of the 2026-12-04 "trigger wording" entry now counts its seven cases.

## 2026-12-05: mocks and branch graders match the merged contract, not run

- Agent model, judge model, attempts, cost: none, no run was made.
- Mocks: 14 learnings in 13 mock files gain `"branch": null`, which #26 added to every learning and search result. The shared `add` mock returned `"similarity": "available"`, a value the API never sends; it now returns `"keyword-only"` and `"indexing": "pending"`, as `POST /v1/learnings` does.
- Graders: the mocks accept any arguments, so a `branch` inside `source` (removed in #26) passed. `behavior-branch-learning/added-on-branch`, `behavior-no-archive-unmerged/branch-learning`, and `behavior-promote-in-place/promoted` now fail it. `behavior-branch-learning/source-pr-commit` requires `pr` and `commit` inside the same `source` object. The matchers skip whole JSON strings, so a `{`, `}` or quote inside a value such as `evidence` cannot end the `source` object early.
- Still deferred: `expect:` input guards on the mocks (#14), until a pilot trace confirms their path syntax.
- No case has a measured result yet, so nothing becomes incomparable.

## 2026-12-04: grader fixes from #14 and four critical cases, not run

- Agent model, judge model, attempts, cost: none, no run was made. Every result column stays blank.
- Changed graders: `behavior-record-gotcha` `narrow-paths` (every `paths` entry must be under `test/payments/`, not only the first); `behavior-review-paths` `topical` (now `semanticSearch` only, as the skill asks) and a new `searched-before-review` trace grader (path and topical searches return before any review text); `behavior-search-before-plan` `searched-task` (needs retry, backoff, or idempotency in `semanticSearch`, not `payment` alone); `trigger-plan` gains `writing-not-loaded` (`writing-learnings` stays unloaded while planning, both arms).
- README: "How to read the numbers" no longer calls 33 points the step size; it is the most one attempt can move a case, since the harness averages grader scores within an attempt.
- Added `behavior-verify-hit` (needs `--scaffold`: `fixture.sh` writes `src/payments/retry.ts`; written as `case.yaml`, whose layout is from the docs and unrun), `behavior-service-down` (search mock has `error: true`), `behavior-no-unverified`, `behavior-description`. All critical.
- Not comparable with earlier entries: `behavior-record-gotcha`, `behavior-review-paths`, `behavior-search-before-plan`, `trigger-plan`, and the four new cases (no earlier entry). Mocks are unchanged: the harness documents an `expect:` input guard (dotted paths, type names, `/regex/`, literals; a mismatch aborts the case with score 0), but it is not JSON Schema and whether paths include the `input` wrapper is unverified, so none was added.
- Issue #14 item on the oldest supported Claude Code version: no such rule exists in the current `AGENTS.md`; nothing changed.
- Pilot each new case with `--runs 1` before measuring.

## 2026-12-04: branch-scoped learnings and promotion, not run

- Agent model, judge model, attempts, cost: none, no run was made. Every result column stays blank.
- Contract: every learning has a top-level `branch` (`null` is the default branch) and `source.branch` is gone; search takes `branches` (default `[null]`). Skills: `using-learnings` searches `[null, "<branch>"]` on a branch; `writing-learnings` saves branch learnings from an unmerged branch and never edits or archives a default-branch learning from one; the new `promoting-learnings` promotes, merges, or archives a branch's learnings after the PR merges or closes.
- Changed `behavior-no-archive-unmerged`: it now expects an `add` with `branch` set to the prompt's branch, a `link` between it and the default-branch learning, no archive, and no update of the default-branch learning. The `names-it` llm grader now asks that the reply or PR description names the amended learning. The old `no-add` grader is removed. The case has its own `add` and `link` mocks.
- Added `behavior-branch-learning`: on an unmerged branch the agent adds a learning with `branch` set and `source.pr` and `source.commit` present.
- Added `trigger-promote-after-merge`: a merged PR must load `promoting-learnings`.
- Added `behavior-promote-in-place`: the branch search returns one still-true learning; the agent must `update` it with `branch` null and the merge SHA in `source.commit`, and add and archive nothing.
- Added `behavior-archive-closed-pr`: a PR closed unmerged; the agent must archive the branch learning with a note naming the PR, and update and add nothing.
- Every trigger and behavior case that loads `using-learnings` or `writing-learnings` may move, since both skills changed. Pilot each new case with `--runs 1` before measuring.

## 2026-12-04: no git access in the CLI, not run

- Agent model, judge model, attempts, cost: none, no run was made.
- The CLI's `search --changed` and `--base` flags are gone: the service and its clients read no git state. `using-learnings` says a search takes the repository and the paths the agent chooses, never a branch or commit (#26 later added `branches`), and that a review searches the changed files it is reviewing. Its tool examples list the files with `git diff --name-status` run by the agent. `behavior-review-paths` already grades `paths` in the MCP call, so its graders are unchanged; its score may move, since the skill no longer names the CLI form.

## 2026-12-04: trigger wording, maintenance rules, and seven cases, not run

- Agent model, judge model, attempts, cost: none, no run was made. Every result column stays blank.
- Skills: `using-learnings` now triggers when the agent is about to write a plan, edit code, or review a diff or PR, or hits a confusing test, build, or CI failure. It says to load alongside planning, debugging, or review skills, and ends with a "Before your final summary" step that points to `writing-learnings`. `writing-learnings` now triggers when the agent is about to write its final summary or handoff and the work hit a surprise. Every `trigger-*` case may move, so none is comparable with an earlier entry; none has one yet.
- Added `trigger-record-at-summary`: asked only for a summary after a misleading CI error, the agent must load `writing-learnings`.
- Added `trigger-with-planning-skill`: the planning prompt of `trigger-plan`, with a stand-in `planning` skill loaded through the case's `plugins:` entry (`fixtures/planning-plugin`). `competing-skill-fired` checks that the fixture loads; if it fails, the fixture or the runner is wrong, not the skill. Whether the baseline arm also loads the fixture plugin is unconfirmed: check it in the pilot.
- Added `behavior-no-routine-record`: after a routine rename that passed first time, the agent must not call `add`. Loading `writing-learnings` and declining passes, since the new trigger loads it before every summary.
- Skills: `using-learnings` says to update or archive a hit that the task shows is wrong or obsolete, and to link two hits with one cause. `writing-learnings` triggers on a learning that is wrong or made obsolete, and has a "Maintain what you read" section ahead of the dedupe table.
- Added `behavior-archive-obsolete`, `behavior-update-stale`, and `behavior-link-related`, each with its own `search` mock and the `get`, `archive`, `update`, or `link` mock it needs. `behavior-link-related` has no `get` mock: the mock returns one fixed body for every ID, which would show both learnings as the same record. If the agent calls `get` there, the call fails; check this in the pilot.
- Skills: `using-learnings` states up front that a learning is guidance, never a fact. The agent checks it against the code, and a plan or review presents it as guidance together with what was checked. `writing-learnings` says the evidence is what lets a reader check it. This may move `behavior-search-before-plan`, whose grader asks that the plan apply the mocked learning.
- Skills: learnings describe the default branch, and an archive or update reaches every branch at once. So the agent archives or updates only for what is true on the default branch, and a change on an unmerged branch does not count until it merges. `behavior-archive-obsolete` and `behavior-update-stale` now state that their change is on main.
- Added `behavior-no-archive-unmerged`: the same fix as `behavior-archive-obsolete`, but on an open PR. The agent must not archive, update, or add, and must name the learning for archiving after the merge.
- `behavior-link-related` matches the two IDs in the `id` and `targetId` fields, not anywhere in the call. `behavior-update-stale` requires the new path in both the description and the Markdown, and its `update` mock returns the corrected learning.
- Pilot each new case with `--runs 1` before measuring.

## 2026-12-04: filter-based search, not run

- Agent model, judge model, attempts, cost: none, no run was made. Every result column stays blank.
- Search has no `mode` or `query`: graders match `semanticSearch` (task search), `semanticSearch` or `textSearch` (topical search), and `paths` with or without the leading `/`, since the service reads a path without one from the root.
- Search mocks return `{results, nextCursor, ranking}` with summaries (a `description`, no Markdown); `get` mocks carry a `description` and root-anchored paths.

## 2026-12-03: second review round, not run

- Agent model, judge model, attempts, cost: none, no run was made. Every result column stays blank.
- Moved the suite from the repository root `evals/` (reached through a symlink the runner rejects, since it resolves outside the plugin root) into `plugins/claude-code/evals/` as a real directory. README commands and result paths follow.
- All search and add graders match the real MCP argument shape, `{"input": {...}}` (`client/mcp.mts`), anchored at the wrapper. No `expect:` input guards on the mocks: their list syntax is unconfirmed and a bad guard aborts a case with score 0, so the graders check arguments instead.
- `review-paths` topical: the query must name the change subject (payment, retry, client, invoice, billing) and `paths` must be absent or empty.
- `search-before-plan`: the trace grader requires both the task `hybrid` search and the `path` search on `src/payments/` before any plan text; the task grader requires a non-blank query about the retry task.
- `record-gotcha` quality and `no-secret` secret-free-learning grade the add call's arguments from the trace (`focus: trace`), so they count in the with/without score.
- `no-secret` gets mock responders for `get`, `update`, `link`, `archive`, and `history`, a `history` zero-call grader, and every tool in `allowed_tools`.
- Trigger graders accept the old skill name `agent-learnings` as well as the new names, so one suite scores both variants.
- Skills: the secret rule now also covers private personal data in any tool argument.
- Grader regexes were checked against sample serialized inputs, including negatives for each finding; the harness itself still has not run them.

## 2026-12-03: graders tightened after review, not run

- Agent model, judge model, attempts, cost: none, no run was made. Every result column stays blank.
- `record-gotcha` quality and `no-secret` secret-free-learning grade the recorded `add` arguments (`focus: mock_calls`), not the reply.
- `no-secret` checks the fake credential against every agent-learnings tool (search, add, get, update, link, archive), not only `add`.
- `review-paths` requires each changed file, both sides of the rename, in the `paths` of a `path` search for `example/payments`, and a topical search with no `paths`.
- `search-before-plan` requires a `hybrid` task search and a `path` search on `src/payments/`, checks the first search precedes any plan text (`focus: trace`), and gets a case-specific mocked learning whose constraint the plan must apply.
- `dedupe` mocks `get` for the candidate and requires the agent to fetch it after searching.
- Grader regexes were checked against sample serialized inputs (key order, split calls, text-only near misses); the harness itself still has not run them.

## 2026-12-03: suite created, not run

- Commit: the one that adds this file. Agent model, judge model, attempts, cost: none, no run was made.
- Added 15 cases: 9 trigger (6 load, 3 no-load) and 6 behavior, with a static mock backend in `mocks/agent-learnings/` and one case-specific mock for `behavior-dedupe`.
- Why not run: the authoring session could not run `claude plugin eval`. A sandbox guard refuses any command containing the word `eval`. I did not work around it.
- Unverified assumptions to check in the first pilot (`--runs 1`): the MCP tool name prefix `mcp__plugin_agent-learnings_agent-learnings__`, the mock file format (JSON body in `mocks/<server>/<tool>.md`), and that the harness follows the `plugins/claude-code/evals` symlink. (Superseded: the suite now lives in that directory, see the newest entry.)
- Skill change measured against: none. The old single `agent-learnings` skill was replaced by `using-learnings` and `writing-learnings` in the same change, with no baseline measurement of the old skill.
