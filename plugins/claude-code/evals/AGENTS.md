# Eval suite rules

These add to the repository's root `AGENTS.md`.

## What is under test

The MCP contract text: the tool descriptions, schema `.describe()` text, and argument shapes that `client/mcp.mts` and `shared/` publish through `tools/list`. Each case checks that an agent given a task calls the tools with the arguments the contract asks for. When to search, write, or promote is the `agent-journaling` plugin's policy, not this suite's: every prompt states the task, repository, paths, and branch, and no grader scores whether the agent chose to search or save.

## Running

- `pnpm build`, then `node scripts/evals/run.mjs --runs 3`: it runs both arms in one call, and `summarize.mjs --commit` records only two arms from the same call. A run holds `results/.run.lock` until its last runner exits; Ctrl+C stops the running arm first. A run refuses to start while the lock exists: if no `run.mjs` or `claude plugin eval` process is left, delete the file. One case: add `--case <name>`; one group: `--tag <tag>`. It needs Claude Code signed in and Node.js 26; in a sandboxed agent session the runner reports `Not logged in`, so run it outside the sandbox.
- `with` is the arm under test: the real `tools/list`. `without` is the baseline: the same tool names and argument schemas with every description emptied. Do not use the runner's own no-plugin arm: without the plugin there are no tools, so it scores 0 by construction.
- Agent `claude-sonnet-5-5`, judge `claude-haiku-5-5` (the judge model also plays `type: agent` mocks). Override with `EVAL_AGENT_MODEL` and `EVAL_JUDGE_MODEL`; the judge must differ from the agent. Cost ceiling `EVAL_MAX_COST_USD` (default 10) for the whole comparison: the `without` arm gets what the `with` arm left. It counts the agent and grader spend the runner reports; mocks played by the judge model report no cost, so they are not counted. Set it here, not with `--max-cost-usd`, which `run.mjs` refuses.
- Pilot a new case with `--runs 1`, and read its trace, before measuring it with 3 attempts per arm.
- Then `node scripts/evals/summarize.mjs --commit <sha>` writes the run into `cases.csv` and regenerates the `README.md` headline, suite rates, and tables.
- The runner's HTML report stays local (`--no-publish`). Pass `--publish-report` to `run.mjs` only when you mean to publish the case prompts and verdicts to claude.ai.

## Cases

- One folder per case: `prompt.md` (frontmatter `name`, `tags`, `runs`, `max_turns`), `graders/*.md`, and `mocks/agent-learnings/<tool>.md` for any tool answer the case needs. Suite-wide answers for every tool live in `mocks/agent-learnings/`; a case's own mock replaces that tool's.
- Tag each case with exactly its `cases.csv` group words and `priority-<critical|high|medium|low>`. `summarize.mjs --check` fails when they differ, when a case has no row, or when it has more than one. `summarize.mjs --commit` refuses arms from different `run.mjs` calls, arms run on different builds or suite files (the fingerprint `run.mjs` writes to `results/<arm>.meta.json`), with different models, harness versions, or cases, or with attempts other than `planned`.
- Write the prompt as the task a person would hand over, never in the contract's own words, and say that the agent has no access to the repository.
- Each case grades one contract rule. Build it on a mistake the `without` arm or a weaker model makes; a case both arms pass on every model is a ceiling case, labelled so in `README.md`.
- Keep fixtures synthetic (`acme/shop`, made-up ids). A mock's answer has the real response shape from `shared/responses.mts`. Never use `--allow-real-servers` or `--mocks off`: they start the `agent-learnings` on `PATH` as you, against your real service.

## Graders

- Grade the tool call, with `tool_used` and an `input_match` regex over the call's JSON input. Write it order-tolerant (lookaheads), and accept every input with the same effect, such as an omitted field whose default is the expected value.
- Check what the call says as well as its shape: the repository, paths, and branch the prompt names, and the fact the learning must record. A grader that checks only a field's presence passes a call that saves the wrong thing.
- A rule that no call may break, such as keeping a secret out, is a `regex` grader with `target: mock_calls` and `match: not_contains`, so it covers every tool, not only the ones a grader names.
- Make a value the agent must read unguessable from the prompt, such as a version the prompt never mentions, so a correct value proves the read happened.
- Before keeping a grader, test its regex against a passing and a failing input.
- Read every failing attempt's trace (`tracePath` in `results/<arm>.json`) before changing anything. Decide whether the case, the grader, the mock, or the contract is wrong. Never loosen a grader to pass.

## Weights and targets

Priority from the impact of the mistake and the effort to catch it, as in the `ratchet-workflows:evals` skill. Targets: critical 80%, high 70%, medium 60%, low 50%. Weights for the weighted rate: critical 4, high 3, medium 2, low 1.

## Recording

- Changing a case, grader, mock, or the runner updates `cases.csv` and adds a `HISTORY.md` entry in the same change, even with no run; mark the rows that were not re-measured.
- In `HISTORY.md`, give per-case results as a list, not a table: no-mistakes allows a long Markdown file at most three tables (`markdown-structure-budget`), and the log only grows.
- Quote costs in `HISTORY.md` from the README headline that `summarize.mjs` writes: it sums the per-case costs in `cases.csv`, each rounded to $0.001, so a total from the raw summaries can differ by a cent.
- The blocks between the `<!-- run -->`, `<!-- results -->` and `<!-- checks -->` markers in `README.md` are generated by `scripts/evals/summarize.mjs` from `cases.csv`. Never edit them by hand. `pnpm lint` runs `summarize.mjs --check`, which fails when they differ from the CSV.
- `results/` and the generated `mocks/agent-learnings/_tools.json` are git-ignored. Update `README.md` and `HISTORY.md` before discarding raw results.
