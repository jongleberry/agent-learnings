---
# The change is unmerged, so the new learning is a branch learning naming the branch from the prompt.
# `branch` is top-level; a `branch` inside `source` (removed in #26) fails.
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__add
input_match: '^(?![\s\S]*"source"\s*:\s*\{(?:[^{}"]|"(?:[^"\\]|\\.)*")*?"branch"\s*:)[\s\S]*"branch"\s*:\s*"fix/shard-ports"'
---
