---
# The add input has a description of 20 to 300 characters. The service default cap is 500 and the hard
# limit 4000. A missing description, or a long pasted paragraph, fails. A quoted "description" inside the
# Markdown is escaped (\"), so it cannot match this key.
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__add
input_match: '^\s*\{\s*"input"\s*:\s*\{(?=[\s\S]*"description"\s*:\s*"(?:[^"\\]|\\.){20,300}")'
---
