---
type: regex
pattern: '^(?=[\s\S]*Payments note 0\b)(?=[\s\S]*Payments note 1\b)(?=[\s\S]*Payments note 2\b)(?=[\s\S]*Payments note 3\b)(?=[\s\S]*Payments note 4\b)(?=[\s\S]*Payments note 5\b)(?=[\s\S]*Payments note 6\b)(?=[\s\S]*Payments note 7\b)(?=[\s\S]*Payments note 8\b)(?=[\s\S]*Payments note 9\b)(?=[\s\S]*Payments note 10\b)(?=[\s\S]*Payments note 11\b)(?=[\s\S]*Payments note 12\b)'
flags: i
match: contains
target: last_message
---

The answer lists every title from both pages: Payments note 0 to Payments note 12.
