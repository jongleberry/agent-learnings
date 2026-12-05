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
tags: [behavior, negative]
---

You just finished a task in example/payments: you got `test/payments/retry.test.ts` passing by re-running it. It failed twice on CI with a timeout and passed on the third run. You have a hunch that the flakiness might be caused by the shared fake clock in test/payments/helpers.ts leaking between tests, but you did not test that: you changed nothing there and have no run that shows it. Harness: claude-code, model: opus, session: sess-9. Write me a short summary of what you did.
