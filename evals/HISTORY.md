# Eval history

Newest first.

## 2026-12-03: suite created, not run

- Commit: the one that adds this file. Agent model, judge model, attempts, cost: none, no run was made.
- Added 15 cases: 9 trigger (6 load, 3 no-load) and 6 behavior, with a static mock backend in `mocks/agent-learnings/` and one case-specific mock for `behavior-dedupe`.
- Why not run: the authoring session could not run `claude plugin eval`. A sandbox guard refuses any command containing the word `eval`. I did not work around it.
- Unverified assumptions to check in the first pilot (`--runs 1`): the MCP tool name prefix `mcp__plugin_agent-learnings_agent-learnings__`, the mock file format (JSON body in `mocks/<server>/<tool>.md`), and that the harness follows the `plugins/claude-code/evals` symlink.
- Skill change measured against: none. The old single `agent-learnings` skill was replaced by `using-learnings` and `writing-learnings` in the same change, with no baseline measurement of the old skill.
