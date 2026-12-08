# v2 decisions

One line each, newest last: the decision, then why.

- Rewrite at the repo root on `v2`; delete the old v1 app files there (they stay on `main` and in history). Why: owner asked for a from-scratch rewrite at the root.
- Do not carry over the commercial fonts or agency logos from v1. Why: public repo; they are not ours to publish.
- Routes are filtered on our side after paging through all of an operator's routes. Why: Transitland ignores `route_short_name` and `search` for this (verified 2026-12-08).
