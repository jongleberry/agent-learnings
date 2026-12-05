---
# The gotcha comes from the unmerged change, so the learning sets the branch from the prompt.
# `branch` is top-level; a `branch` inside `source` (removed in #26) fails.
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__add
input_match: '^(?![\s\S]*"source"\s*:\s*\{(?:[^{}"]|"(?:[^"\\]|\\.)*")*?"branch"\s*:)[\s\S]*"branch"\s*:\s*"feat/idempotent-retries"'
min: 1
max: 1
---
