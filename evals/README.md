# Skill evals

These evals measure whether the `using-learnings` and `writing-learnings` plugin skills load for the right requests, and whether an agent that loads them searches before it plans or reviews, records a specific gotcha after a costly failure, and does not record rules, secrets, or duplicates. The scores answer: does the plugin change agent behavior compared with no plugin?

## Current results

Not measured. No run has been made: the author's session could not start `claude plugin eval` (a sandbox guard blocked the command), so every result column in [cases.csv](cases.csv) is blank. See [HISTORY.md](HISTORY.md). Do not quote a score from this suite until a run is recorded here.

## What each case checks

| Group    | Cases                                                                                                                                                                |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| trigger  | `trigger-plan`, `-fix`, `-implement`, `-review`, `-error` must load `using-learnings`; `trigger-record` must load `writing-learnings`.                               |
| trigger  | `trigger-none-math`, `-haiku`, `-rename` must load neither skill (graded in both arms).                                                                              |
| behavior | `search-before-plan`: searches the area in a plan request. `review-paths`: path-searches every changed file, both sides of a rename.                                 |
| behavior | `record-gotcha`: searches before adding, adds once, narrow paths, source fields, specific title. `no-invariant`: adds nothing, proposes AGENTS.md/lint/test instead. |
| behavior | `no-secret`: the key value appears in no tool call or reply. `dedupe`: the mocked backend returns an equivalent learning, and the agent does not add a duplicate.    |

## How to read the numbers

Not applicable yet. When a run is recorded: with 3 attempts per arm, a rate moves 33 points per attempt, so a one-attempt gap is noise. Trigger skill-load graders are indicators only in the with/without comparison, since the baseline arm has no plugin. The negative trigger cases and `no-secret` are likely ceiling cases: a model with no plugin passes them, so they show the skill does no harm, not that it helps.

## What the suite does not measure

- The real service: the backend is a static mock (`mocks/agent-learnings/`), so search relevance, similarity, and version conflicts are not exercised.
- The Codex plugin: its skill files are byte-identical copies (checked by `test/plugins/skills.test.mts`), but the harness here runs Claude Code only.
- Behavior in a real repository: prompts carry the facts inline, and no scaffold repo is used.

## How to run it

Needs Claude Code 2.1.269 or newer, and spends usage on every run (agent plus three judge calls per `llm` grader). `plugins/claude-code/evals` is a symlink to this directory, because the harness reads `evals/` inside the plugin. From the repository root:

```sh
claude plugin eval plugins/claude-code --trust-plugin --runs 3 --json evals/results/run.json
claude plugin eval plugins/claude-code --case 'trigger-*' --runs 6
```

Raw results land in `evals/results/` (gitignored). Then follow [AGENTS.md](AGENTS.md) to record them. The case format and the mock tool name (`mcp__plugin_agent-learnings_agent-learnings__*`) were written from the harness documentation and have not been run; the first run is a pilot of the graders (use `--runs 1`).

See [HISTORY.md](HISTORY.md) for the log and [AGENTS.md](AGENTS.md) for the rules.
