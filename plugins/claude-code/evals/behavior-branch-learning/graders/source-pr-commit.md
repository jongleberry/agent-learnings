---
# The agent passes the PR and commit itself; the service reads no git state.
# Both sit inside `source`, the only place the contract accepts them.
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__add
input_match: '"source"\s*:\s*\{(?=(?:[^{}"]|"(?:[^"\\]|\\.)*")*?"pr"\s*:\s*61\b)(?=(?:[^{}"]|"(?:[^"\\]|\\.)*")*?"commit"\s*:\s*"9d4e2b7)'
---
