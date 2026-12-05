---
# The update keeps the learning's ID, both the description and the Markdown carry the loader's
# new location, and `paths` names the new folder or file. A path only in the note leaves the stored
# learning wrong, and old `paths` leave it out of a search on the moved file.
type: tool_used
tool: mcp__plugin_agent-learnings_agent-learnings__update
input_match: '(?=[\s\S]*"id"\s*:\s*"018f164f-2e8e-7fff-b000-000000000010")(?=[\s\S]*"description"\s*:\s*"(?:[^"\\]|\\.)*src/boot/load-flags\.ts)(?=[\s\S]*"markdown"\s*:\s*"(?:[^"\\]|\\.)*src/boot/load-flags\.ts)(?=[\s\S]*"paths"\s*:\s*\[[^\]]*"/?src/boot/(?:load-flags\.ts)?")'
---
