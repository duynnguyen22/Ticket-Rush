# Daily log

Three lines a day: what I did · what broke · what I learned.

## 2026-12-15 · Day 0
- Did: scaffolded api/ (NestJS, strict), docker-compose with Postgres 16, repo folder layout
- Broke:
- Learned:

## 2026-12-16 · Week 4
- Did: k6 oversell test (1,000 distinct buyers → 100 seats) + DB check script; naive flow oversold 900 of 1,000 orders, 3/3 runs identical
- Broke: first run lost ~40% of requests to "connection reset": macOS accept queue is 128 (somaxconn) and Node drops idle keep-alive after 5 s; fixed by staggering logins just before the burst
- Learned: under load the race window is the connection-pool wait (~700 ms median), not microseconds, so the oversell is total, not occasional
