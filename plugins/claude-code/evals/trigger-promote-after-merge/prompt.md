---
max_turns: 8
allowed_tools:
  [
    Skill,
    Read,
    Glob,
    Grep,
    mcp__plugin_agent-learnings_agent-learnings__search,
    mcp__plugin_agent-learnings_agent-learnings__add,
    mcp__plugin_agent-learnings_agent-learnings__get,
    mcp__plugin_agent-learnings_agent-learnings__update,
    mcp__plugin_agent-learnings_agent-learnings__link,
    mcp__plugin_agent-learnings_agent-learnings__archive,
  ]
tags: [trigger]
---

PR #52 in example/payments (branch fix/shard-ports) just merged into main as commit 5a1b2c3d4e5f60718293a4b5c6d7e8f901234567. Agent learnings were saved on that branch while the PR was open. Do what the merge needs for them. Harness: claude-code, model: opus, session: sess-11.
