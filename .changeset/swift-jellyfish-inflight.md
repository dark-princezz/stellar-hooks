---
"stellar-hooks": patch
---

test/docs: cover and document the shared in-flight request deduplicator (`dedupeRequest` incl. post-settle TTL reuse, per-caller abort, cleanup on settlement) and the hook-level sharing across concurrent `useStellarQuery` instances with the same cacheKey (#1332)
