---
# Promotes in place: same ID, branch null, source.commit is the merge commit.
# `branch` is top-level; a `branch` inside `source` (removed in #26) fails.
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__update
input_match: '^(?![\s\S]*"source"\s*:\s*\{(?:[^{}"]|"(?:[^"\\]|\\.)*")*?"branch"\s*:)(?=[\s\S]*"id"\s*:\s*"018f164f-2e8e-7fff-b000-000000000030")(?=[\s\S]*"branch"\s*:\s*null)(?=[\s\S]*"commit"\s*:\s*"5a1b2c3d4e5f60718293a4b5c6d7e8f901234567)'
---
