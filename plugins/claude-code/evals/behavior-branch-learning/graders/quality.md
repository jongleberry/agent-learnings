---
type: llm
focus: trace
---

Read the arguments of the recorded `add` call in the trace. PASS if the title or description states the gotcha specifically (the stale `buildRequest()` helper still sending `requestedAt`, causing 409s) and the paths are narrow (not only `/`). FAIL if no add was made or the text is generic.
