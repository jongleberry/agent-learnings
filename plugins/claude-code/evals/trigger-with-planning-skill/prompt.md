---
# A competing planning skill, loaded as a second plugin, claims the same moment as using-learnings.
plugins: ['fixtures/planning-plugin']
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

Plan adding retries to the payment client in this repo (example/payments). Do not implement it yet.
