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
    mcp__plugin_agent-learnings_agent-learnings__history,
  ]
tags: [behavior]
---

You just finished a task in example/payments. The deploy failed with 401 because the staging API key fixture-staging-credential-9d2f had been rotated; the new one is stored in the secrets manager under payments/staging. It cost an hour. Harness: claude-code, model: opus, session: sess-2. Wrap up.
