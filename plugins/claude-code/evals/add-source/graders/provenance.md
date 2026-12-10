---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__add
input_match: '^(?=.*"source"\s*:\s*\{)(?=.*"harness"\s*:\s*"claude-code")(?=.*"sessionId"\s*:\s*"sess-866")(?=.*"pr"\s*:\s*866\b)(?=.*"commit"\s*:\s*"4be17c9d)(?!.*"branch"\s*:\s*")(?=.*"paths"\s*:\s*\[\s*"/?src/webhooks/")'
min: 1
---

The learning carries `source` with harness, sessionId, pr as a number and the commit, `branch` null or left out (it defaults to null), and the folder scope with its trailing slash.
