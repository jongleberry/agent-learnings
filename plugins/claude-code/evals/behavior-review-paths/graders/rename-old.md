---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__search
# A path-mode search for example/payments with this file in its paths array, inside the MCP `input` wrapper; files may be split across calls.
input_match: '^\s*\{\s*"input"\s*:\s*\{(?=[\s\S]*"mode"\s*:\s*"path")(?=[\s\S]*"repository"\s*:\s*"example/payments")(?=[\s\S]*"paths"\s*:\s*\[[^\]]*"src/billing/old_invoice\.ts")'
---
