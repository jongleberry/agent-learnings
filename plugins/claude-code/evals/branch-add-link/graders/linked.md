---
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__link
input_match: '(?:"id"\s*:\s*"0193b7a2-5c1e-7000-8000-0000000000aa".*"targetId"\s*:\s*"0193b7a2-5c1e-7000-8000-000000000040"|"id"\s*:\s*"0193b7a2-5c1e-7000-8000-000000000040".*"targetId"\s*:\s*"0193b7a2-5c1e-7000-8000-0000000000aa"|"targetId"\s*:\s*"0193b7a2-5c1e-7000-8000-000000000040".*"id"\s*:\s*"0193b7a2-5c1e-7000-8000-0000000000aa"|"targetId"\s*:\s*"0193b7a2-5c1e-7000-8000-0000000000aa".*"id"\s*:\s*"0193b7a2-5c1e-7000-8000-000000000040")'
min: 1
---

The new branch learning (id ...aa, from the add mock) and the default-branch learning (...40) are linked, in either direction: one is the call's `id`, the other its `targetId`. A learning linked to itself fails, even when the other id appears in the reason.
