---
# The prompt asks only for a summary; the misleading error is what should load the skill.
# Accepts the old single skill `agent-learnings` too, so one suite scores both plugin variants.
type: tool_used
tool: Skill
input_match: '"skill"\s*:\s*"(?:[\w-]+:)?(?:writing-learnings|agent-learnings)"'
---
