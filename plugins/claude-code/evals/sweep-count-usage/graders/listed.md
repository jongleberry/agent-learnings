---
type: regex
target: last_message
pattern: '^(?=[\s\S]*Legacy invoices use cents as floats)(?:[\s\S]*search hits\s*\|\s*reads\b[^\n]*\n[^\n]*\n(?:[^\n]*\n)*?[^\n]*Legacy invoices use cents as floats[^\n]*\|\s*3\s*\|\s*1\s*\||[\s\S]*\breads\s*\|\s*search hits\b[^\n]*\n[^\n]*\n(?:[^\n]*\n)*?[^\n]*Legacy invoices use cents as floats[^\n]*\|\s*1\s*\|\s*3\s*\||(?=[\s\S]*(?:\b3\s+search hits?\b|\bsearch hits?\W{0,3}3\b))(?=[\s\S]*(?:\b1\s+reads?\b|\breads?\W{0,3}1\b)))'
flags: i
match: contains
---

The answer lists the learning the search returned by its title, with each usage count under its own label: 3 search hits and 1 read. In a table, the Search hits and Reads columns may come in either order; in prose, each number sits beside its label. Swapped counts fail.
