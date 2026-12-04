# Eval rules

Run the suite with `claude plugin eval plugins/claude-code --trust-plugin --no-publish` (without `--no-publish` the report is published to claude.ai), one case with `--case <name>`, one group with `--case 'trigger-*'` or `'behavior-*'`. Pilot a new case with `--runs 1`. Measure with `--runs 3` or more per arm, in the same session as the control. Pin `--model` and `--judge-model` and record them.

## Cases

- One directory per case under `plugins/claude-code/evals/` (this directory), named `<group>-<what>`: `prompt.md`, and graders in `graders/`. Every case has a row in `cases.csv`.
- Prefer deterministic graders (`tool_used`, `tool_order`, `regex`) over an `llm` grader. An `llm` grader states its PASS and FAIL rubric in its body.
- Backends are mocks in `mocks/`. A case-specific mock goes in `<case>/mocks/`. Never point a case at a real service or a real token.
- Prompts carry made-up repositories (`example/...`) and made-up keys. A secret in a prompt is a fake and must say so in the grader.
- Priority: impact times effort to catch. Rules that prevent a leak or a wrong write are critical; the rest follow the `evals` skill defaults.

## Changes

- A change to a case, grader, mock, or either skill updates `cases.csv` and `HISTORY.md` in the same commit. Mark rows not re-measured when no run was made.
- Never loosen a grader to pass. Read failing attempts first.
- Keep `plugins/claude-code/skills` and `plugins/codex/skills` identical; `test/plugins/skills.test.mts` checks it.
- Raw results (`results/`) stay out of git. Record scores in `HISTORY.md`, then `README.md` and `cases.csv`.
