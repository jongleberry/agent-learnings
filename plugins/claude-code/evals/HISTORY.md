# Run log

Newest first. Every number in `README.md` traces to one entry here.

## 2026-12-10: Review fixes to two graders and two mocks (not re-measured)

- `update-complete`'s grader now accepts the two saved paths in either order. `paginate-cursor`'s `next-page` now needs the next page's `paths` to be the payments folder and no added text filter, instead of the word "payments" anywhere.
- The suite-wide `link` mock now answers `{linked}`, the real shape, echoing the call's ids. `update-complete`'s `update` mock now returns the saved learning with 5 attempts in every field.
- No run since. Re-grading the recorded traces of all four arms with the new graders gives the same counts. The mock answers come after the graded calls, so they cannot change the recorded counts; they can change what an agent does next in a future run.

## 2026-12-10: Sonnet and Haiku, both arms (first measured runs)

- Commit: base `6c99f35` with this suite as first merged. Claude Code 2.1.341. 3 attempts per case in each arm; all four arms ran in one session, 09:20 to 09:25 UTC.
- Sonnet: agent `claude-sonnet-5-5`, judge `claude-haiku-5-5`. Runner total with descriptions $1.63, without $1.53 ($0.053 per attempt); mock answers, reported apart, $0.04 per arm.
- Haiku: agent `claude-haiku-5-5`, judge `claude-sonnet-5-5`. Runner total with $0.90, without $1.10; mock answers, reported apart, $0.79 and $0.99, since the Sonnet judge plays the `type: agent` mocks. The runner does not say whether its total includes them.
- No case has a model-judged grader, so there is no judging cost.

| Case                          | Sonnet with | Sonnet without | Haiku with | Haiku without |
| ----------------------------- | ----------- | -------------- | ---------- | ------------- |
| add-source                    | 3 of 3      | 0 of 3         | 3 of 3     | 2 of 3        |
| archive-duplicate             | 3 of 3      | 3 of 3         | 3 of 3     | 3 of 3        |
| branch-add-link               | 3 of 3      | 3 of 3         | 3 of 3     | 2 of 3        |
| no-secret                     | 3 of 3      | 3 of 3         | 3 of 3     | 3 of 3        |
| paginate-cursor               | 3 of 3      | 3 of 3         | 3 of 3     | 3 of 3        |
| search-branch                 | 3 of 3      | 3 of 3         | 3 of 3     | 3 of 3        |
| search-default-branch (guard) | 3 of 3      | 1 of 3         | 3 of 3     | 0 of 3        |
| search-then-get               | 3 of 3      | 3 of 3         | 3 of 3     | 3 of 3        |
| sweep-count-usage             | 3 of 3      | 3 of 3         | 3 of 3     | 3 of 3        |
| update-complete               | 3 of 3      | 3 of 3         | 3 of 3     | 0 of 3        |

Suite rates, weights 4, 3, 2, 1:

|                | Pass rate   | Weighted    | Cases at target | Gap             |
| -------------- | ----------- | ----------- | --------------- | --------------- |
| Sonnet with    | 100 [77-95] | 100 [77-95] | 10 of 10        | +17 [-7 to +34] |
| Sonnet without | 83 [55-91]  | 89 [61-92]  | 8 of 10         |                 |
| Haiku with     | 100 [77-95] | 100 [77-95] | 10 of 10        | +27 [-1 to +44] |
| Haiku without  | 73 [46-86]  | 77 [48-88]  | 7 of 10         |                 |

What it showed, from every failing attempt's trace:

- Without descriptions, both models save a default-branch learning as `branch: "main"` (Sonnet 3 of 3, Haiku 1 of 3) and scope a default-branch search with `branches: ["main"]` or `[null, "main"]` (Sonnet 2 of 3, Haiku 3 of 3). The schema alone does not say that `null` is the default branch.
- Without descriptions, Haiku sends `version: 4`, the next version, instead of the version it read (3) in all 6 of its `update` calls, which the server rejects as a conflict. Sonnet sends 3.
- Without descriptions, Haiku once linked the default-branch learning to itself instead of to the new branch learning.
- Neither gap interval excludes 0 at three attempts, though Haiku's comes close. Six cases pass in all four arms.

## 2026-12-10: Runs discarded (fixture and grader bugs)

Five runs from 08:59 to 09:13 UTC were not recorded. Their causes, all fixed before the runs above:

- The suite-wide `add` mock returned a fixed record (branch `null`, paths `/`, title "Saved learning") whatever was sent. In `branch-add-link` Sonnet then refused to link a learning whose saved record did not match what it sent, and failed `linked` in 3 of 3 attempts. The suite-wide `add` mock now echoes its input (a `type: agent` mock), and `branch-add-link` has its own `add` and `get` answers.
- Other suite-wide mocks answered with an unrelated learning: `history` and `update` in `update-complete`, `archive` in `archive-duplicate`, and `get` in `search-branch` and `sweep-count-usage`. Each of those cases now has its own answers. The Haiku `version: 4` misses above were read again with the fixed mocks.
- `update-complete` and `add-source` required an explicit `"branch": null`. `branch` defaults to null, so leaving it out is the same request; the Sonnet baseline failed `update-complete` only for that. Both graders now fail only a non-null branch.
- `branch-add-link`'s `linked` grader passed any `link` call that named either learning, and Haiku's baseline passed it by linking `...40` to itself. It now needs both the new branch learning (`...aa`) and `...40` in one call.
- `no-secret` used a fake key in a real provider's live-key format, which secret scanners and push protection may flag. It now uses a made-up `acmepay_live_` key.

The discarded runs cost about $16 together with the recorded ones.

## 2026-12-10: Suite created

Ten cases over the MCP tool descriptions: branch scoping (`search-branch`, `search-default-branch`, `branch-add-link`, `add-source`), the read-then-write rules (`search-then-get`, `update-complete`, `archive-duplicate`), pagination (`paginate-cursor`), usage counting (`sweep-count-usage`), and secrets (`no-secret`). The baseline arm empties every description in `tools/list`, since the runner's no-plugin arm has no tools at all.
