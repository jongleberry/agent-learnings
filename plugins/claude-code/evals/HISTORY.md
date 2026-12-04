# Eval history

Newest first.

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
