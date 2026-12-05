# Skill evals

These evals measure whether the `using-learnings` and `writing-learnings` plugin skills load for the right requests, and whether an agent that loads them searches before it plans or reviews, records a specific gotcha after a costly failure, and does not record rules, secrets, or duplicates. The scores answer: does the plugin change agent behavior compared with no plugin?

## Current results

Not measured. No run has been made: the author's session could not start `claude plugin eval` (a sandbox guard blocked the command), so every result column in [cases.csv](cases.csv) is blank. See [HISTORY.md](HISTORY.md). Do not quote a score from this suite until a run is recorded here.

## What each case checks

| Group    | Cases                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| trigger  | `trigger-plan`, `-fix`, `-implement`, `-review`, `-error` must load `using-learnings`; `trigger-record` (asked to save) and `trigger-record-at-summary` (asked only for a summary after a misleading error) must load `writing-learnings`. `trigger-with-planning-skill` must load `using-learnings` while a competing `planning` skill, loaded from a fixture plugin, also matches.                                                                                                                                               |
| trigger  | `trigger-none-math`, `-haiku`, `-rename` must load neither skill (graded in both arms).                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| behavior | `search-before-plan`: a `semanticSearch` on the task and a `paths` search on the area before any plan text, and the plan applies the mocked learning. `review-paths`: every changed file, both sides of a rename, in a search's `paths`, plus a topical search.                                                                                                                                                                                                                                                                    |
| behavior | `record-gotcha`: searches before adding, adds once, narrow paths, source fields, specific title. `no-invariant`: adds nothing, proposes AGENTS.md/lint/test instead. `no-routine-record`: a routine task with no surprise adds nothing. `archive-obsolete`: archives a learning the agent's change made obsolete. `update-stale`: updates a learning whose named file moved. `link-related`: links two accurate learnings with one cause. `no-archive-unmerged`: leaves a learning active while its fix is only on an unmerged PR. |
| behavior | `no-secret`: the key value appears in no call to any agent-learnings tool, nor in the reply. `dedupe`: the agent fetches the equivalent learning the mock returns and does not add a duplicate.                                                                                                                                                                                                                                                                                                                                    |

## How to read the numbers

Not applicable yet. When a run is recorded: with 3 attempts per arm, a rate moves 33 points per attempt, so a one-attempt gap is noise. Trigger skill-load graders are indicators only in the with/without comparison, since the baseline arm has no plugin. A case whose graders are all skill-load checks, such as `trigger-plan`, is the exception: the harness scores those graders in both arms, so its no-plugin arm cannot pass and its delta equals its with-plugin score. A `trigger-*` delta therefore measures skill loading, not outcome quality. The baseline arm also has no agent-learnings tools, so it cannot earn search or write points: a positive delta measures installing the plugin, not the skill split. The negative trigger cases and `no-secret` are likely ceiling cases: a model with no plugin passes them, so they show the skill does no harm, not that it helps.

## What the suite does not measure

- The real service: the backend is a static mock (`mocks/agent-learnings/`), so search relevance, similarity, and version conflicts are not exercised.
- The skill split itself: the harness compares with and without the plugin only. To compare the old `agent-learnings` skill with the split skills, copy this suite into a checkout of the base commit's plugin (`plugins/claude-code/evals/`; that checkout has no suite of its own), then run the same command with the same `--model`, `--judge-model`, mocks, and runner once in each checkout, each with its own `--output-dir`, in the same session. Compare the plugin-enabled results in the two `aggregate-result.json` files. The trigger graders accept the old name `agent-learnings` as well as the new names, so both variants are scored by the same cases. A run of the base variant with this suite measures the old skill against the new cases (for example, it has no separate recording skill), not the old skill's own expectations.
- The Codex plugin: its skill files are byte-identical copies (checked by `test/plugins/skills.test.mts`), but the harness here runs Claude Code only.
- Behavior in a real repository: prompts carry the facts inline, and no scaffold repo is used.

## How to run it

Needs Claude Code 2.1.269 or newer, and spends usage on every run (agent plus three judge calls per `llm` grader). This directory is `plugins/claude-code/evals/`, inside the plugin root, because the runner rejects an evals directory that links outside the plugin. From the repository root:

```sh
claude plugin eval plugins/claude-code --trust-plugin --no-publish --runs 3 --json plugins/claude-code/evals/results/run.json
claude plugin eval plugins/claude-code --trust-plugin --no-publish --case 'trigger-*' --runs 6
```

Without `--no-publish`, the runner also publishes the HTML report privately to claude.ai when the account can publish artifacts; the examples keep it local. Raw results land in `plugins/claude-code/evals/results/` (gitignored). Then follow [AGENTS.md](AGENTS.md) to record them. The case format and the mock tool name (`mcp__plugin_agent-learnings_agent-learnings__*`) were written from the harness documentation and have not been run; the first run is a pilot of the graders (use `--runs 1`).

See [HISTORY.md](HISTORY.md) for the log and [AGENTS.md](AGENTS.md) for the rules.
