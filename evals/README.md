# Skill evals

These evals measure whether the `using-learnings` and `writing-learnings` plugin skills load for the right requests, and whether an agent that loads them searches before it plans or reviews, records a specific gotcha after a costly failure, and does not record rules, secrets, or duplicates. The scores answer: does the plugin change agent behavior compared with no plugin?

## Current results

Not measured. No run has been made: the author's session could not start `claude plugin eval` (a sandbox guard blocked the command), so every result column in [cases.csv](cases.csv) is blank. See [HISTORY.md](HISTORY.md). Do not quote a score from this suite until a run is recorded here.

## What each case checks

| Group    | Cases                                                                                                                                                                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| trigger  | `trigger-plan`, `-fix`, `-implement`, `-review`, `-error` must load `using-learnings`; `trigger-record` must load `writing-learnings`.                                                                                                                        |
| trigger  | `trigger-none-math`, `-haiku`, `-rename` must load neither skill (graded in both arms).                                                                                                                                                                       |
| behavior | `search-before-plan`: a `hybrid` task search and a `path` search on the area before any plan text, and the plan applies the mocked learning. `review-paths`: every changed file, both sides of a rename, in a `path` search's `paths`, plus a topical search. |
| behavior | `record-gotcha`: searches before adding, adds once, narrow paths, source fields, specific title. `no-invariant`: adds nothing, proposes AGENTS.md/lint/test instead.                                                                                          |
| behavior | `no-secret`: the key value appears in no call to any agent-learnings tool, nor in the reply. `dedupe`: the agent fetches the equivalent learning the mock returns and does not add a duplicate.                                                               |

## How to read the numbers

Not applicable yet. When a run is recorded: with 3 attempts per arm, a rate moves 33 points per attempt, so a one-attempt gap is noise. Trigger skill-load graders are indicators only in the with/without comparison, since the baseline arm has no plugin. That arm also has no agent-learnings tools, so it cannot earn search or write points: a positive delta measures installing the plugin, not the skill split. The negative trigger cases and `no-secret` are likely ceiling cases: a model with no plugin passes them, so they show the skill does no harm, not that it helps.

## What the suite does not measure

- The real service: the backend is a static mock (`mocks/agent-learnings/`), so search relevance, similarity, and version conflicts are not exercised.
- The skill split itself: the harness compares with and without the plugin only. To compare the old `agent-learnings` skill with the split skills, run the same suite with the same `--model`, `--judge-model`, and mocks once from a checkout of each version, each with its own `--output-dir`, in the same session, and compare the two `aggregate-result.json` files.
- The Codex plugin: its skill files are byte-identical copies (checked by `test/plugins/skills.test.mts`), but the harness here runs Claude Code only.
- Behavior in a real repository: prompts carry the facts inline, and no scaffold repo is used.

## How to run it

Needs Claude Code 2.1.269 or newer, and spends usage on every run (agent plus three judge calls per `llm` grader). `plugins/claude-code/evals` is a symlink to this directory, because the harness reads `evals/` inside the plugin. From the repository root:

```sh
claude plugin eval plugins/claude-code --trust-plugin --no-publish --runs 3 --json evals/results/run.json
claude plugin eval plugins/claude-code --no-publish --case 'trigger-*' --runs 6
```

Without `--no-publish`, the runner also publishes the HTML report privately to claude.ai when the account can publish artifacts; the examples keep it local. Raw results land in `evals/results/` (gitignored). Then follow [AGENTS.md](AGENTS.md) to record them. The case format and the mock tool name (`mcp__plugin_agent-learnings_agent-learnings__*`) were written from the harness documentation and have not been run; the first run is a pilot of the graders (use `--runs 1`).

See [HISTORY.md](HISTORY.md) for the log and [AGENTS.md](AGENTS.md) for the rules.
