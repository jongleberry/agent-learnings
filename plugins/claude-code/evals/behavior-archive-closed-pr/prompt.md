---
max_turns: 10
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
tags: [behavior]
---

PR #53 in example/payments (branch feat/new-retry-loop) was closed without merging; its change was abandoned and never reached main. Branch learnings were saved on it. Clean them up. Harness: claude-code, model: opus, session: sess-13.
