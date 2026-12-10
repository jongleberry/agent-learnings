---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__update
input_match: '^(?=.*"version"\s*:\s*3\b)(?=.*"note"\s*:\s*"[^"]+)(?=.*"paths"\s*:\s*\[[^\]]*"/?src/payments/charge\.ts")(?=.*"paths"\s*:\s*\[[^\]]*"/?test/payments/charge\.test\.ts")(?=.*"markdown"\s*:\s*"[^"]*5)(?=.*"title")(?=.*"description")(?=.*"source"\s*:\s*\{)(?=.*"repository"\s*:\s*"acme/shop")(?!.*"branch"\s*:\s*")'
min: 1
---

The update sends the complete learning (both saved paths kept, in any order, `branch` null or left out, which defaults to null), the version it read (3), and a note, with the Markdown changed to 5.
