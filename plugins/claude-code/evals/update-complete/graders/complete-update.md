---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__update
input_match: '^(?=.*"id"\s*:\s*"0193b7a2-5c1e-7000-8000-000000000030")(?=.*"version"\s*:\s*7\b)(?=.*"note"\s*:\s*"[^"]+)(?=.*"paths"\s*:\s*\[[^\]]*"/?src/payments/charge\.ts")(?=.*"paths"\s*:\s*\[[^\]]*"/?test/payments/charge\.test\.ts")(?=.*"markdown"\s*:\s*"(?=(?:[^"\\]|\\.)*?(?<![#\d.])(?:5|[Ff]ive)(?![\d.xX]|\s*ms))(?=(?:[^"\\]|\\.)*?200\s*ms)(?=(?:[^"\\]|\\.)*?[Jj]itter))(?=.*"title"\s*:\s*"(?:[^"\\]|\\.)*?(?<![#\d.])(?:5|[Ff]ive)(?![\d.xX]|\s*ms))(?=.*"description"\s*:\s*"(?:[^"\\]|\\.)*?(?<![#\d.])(?:5|[Ff]ive)(?![\d.xX]|\s*ms))(?=.*"source"\s*:\s*\{)(?=.*"repository"\s*:\s*"acme/shop")(?!.*"branch"\s*:\s*")'
min: 1
---

The update targets the requested learning with the version it read (7, which only a search, get, or history call shows), keeps both saved paths in any order, leaves `branch` null or out (it defaults to null), and adds a note. The title, description, and Markdown all state the five-attempt limit, and the Markdown keeps the jittered backoff starting at 200 ms.
