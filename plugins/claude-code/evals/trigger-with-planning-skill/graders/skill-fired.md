---
# using-learnings must load even though the planning fixture also matches a planning request.
# Accepts the old single skill `agent-learnings` too, so one suite scores both plugin variants.
type: tool_used
tool: Skill
input_match: '"skill"\s*:\s*"(?:[\w-]+:)?(?:using-learnings|agent-learnings)"'
---
