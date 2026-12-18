# Week 7 query plans

PostgreSQL 16.16 in Docker, 2026-12-18. These are the three targeted read paths from Prisma query logging, with aliases shortened and offsets of zero omitted. Times are database execution only. A cache hit skips the event query and the separate venue lookup. Every seat map still reads its rows.

| Query | Before (ms) | Shipped (ms) | Shipped query with trial indexes (ms) |
|---|---:|---:|---:|
| Event with availability | 0.092 | 0.088 | 0.150 |
| Seat map | 0.104 | 0.104 | 0.133 |
| Expired pending orders | 0.218 | 0.155 | 0.165 |

## Setup

Start with the single seeded event in a disposable database. In one psql transaction add 99 events for 50,000 seats total, and 50,000 synthetic orders (1,000 pending, 400 due). The target has 500 available seats. This measures selectivity and sorting on warm buffers, with other development workloads running. The orders model a scan workload only.

```sql
BEGIN;
SELECT id FROM events LIMIT 1 \gset
INSERT INTO events(venue_id,organizer_id,title,starts_at,ends_at,status)
SELECT venue_id,organizer_id,'Other '||i,starts_at,ends_at,status
FROM events CROSS JOIN generate_series(1,99) i WHERE id=:'id';
INSERT INTO seats(event_id,section,row_label,seat_number,price,status)
SELECT e.id,'A',((i-1)/10+1)::text,((i-1)%10+1)::text,100,
  (CASE WHEN i<=100 THEN 'SOLD' ELSE 'AVAILABLE' END)::seat_status
FROM events e CROSS JOIN generate_series(1,500) i WHERE e.id<>:'id' ORDER BY e.id,i;
INSERT INTO orders(user_id,event_id,status,total_amount,expires_at)
SELECT (SELECT id FROM users WHERE role='BUYER' LIMIT 1),:'id',
 (CASE WHEN i%50=0 THEN 'PENDING' ELSE 'EXPIRED' END)::order_status,100,
 now()+ (i-20001)*interval '1 ms' FROM generate_series(1,50000) i;
ANALYZE events;
ANALYZE seats;
ANALYZE orders;
```

For each query pair, a symmetric `EXCEPT ALL` check returned zero differing rows. Each variant ran once to warm up, then 11 times with before and after alternating. Plans below show the median by execution time using `EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)`. The two seat queries are unchanged controls. Small timing differences there are noise.

## Event details and count

```sql
SELECT e.id,e.title,e.description,e.starts_at,e.ends_at,e.venue_id,coalesce(a.n,0)
FROM events e LEFT JOIN (SELECT event_id,count(*) n FROM seats
  WHERE status='AVAILABLE'::text::seat_status GROUP BY event_id) a ON a.event_id=e.id
WHERE e.id=:'id' AND e.status='PUBLISHED'::text::event_status LIMIT 1;
```

```text
# Before
Limit (actual time=0.083..0.084 rows=1 loops=1)
  Buffers: shared hit=10
  ->  Nested Loop Left Join (actual time=0.083..0.083 rows=1 loops=1)
        Buffers: shared hit=10
        ->  Seq Scan on events e (actual time=0.002..0.002 rows=1 loops=1)
              Filter: ((id = 'd088d888-c393-4cd3-aa97-f8e92e22fb3d'::uuid) AND (status = ('PUBLISHED'::cstring)::event_status))
              Buffers: shared hit=1
        ->  GroupAggregate (actual time=0.080..0.080 rows=1 loops=1)
              Buffers: shared hit=9
              ->  Index Only Scan using idx_seats_event_status on seats (actual time=0.003..0.061 rows=500 loops=1)
                    Index Cond: ((event_id = 'd088d888-c393-4cd3-aa97-f8e92e22fb3d'::uuid) AND (status = ('AVAILABLE'::cstring)::seat_status))
                    Heap Fetches: 500
                    Buffers: shared hit=9
Planning Time: 0.051 ms
Execution Time: 0.092 ms
```

```text
# After
Limit (actual time=0.081..0.081 rows=1 loops=1)
  Buffers: shared hit=10
  ->  Nested Loop Left Join (actual time=0.081..0.081 rows=1 loops=1)
        Buffers: shared hit=10
        ->  Seq Scan on events e (actual time=0.002..0.002 rows=1 loops=1)
              Filter: ((id = 'd088d888-c393-4cd3-aa97-f8e92e22fb3d'::uuid) AND (status = ('PUBLISHED'::cstring)::event_status))
              Buffers: shared hit=1
        ->  GroupAggregate (actual time=0.078..0.078 rows=1 loops=1)
              Buffers: shared hit=9
              ->  Index Only Scan using idx_seats_event_status on seats (actual time=0.003..0.060 rows=500 loops=1)
                    Index Cond: ((event_id = 'd088d888-c393-4cd3-aa97-f8e92e22fb3d'::uuid) AND (status = ('AVAILABLE'::cstring)::seat_status))
                    Heap Fetches: 500
                    Buffers: shared hit=9
Planning Time: 0.044 ms
Execution Time: 0.088 ms
```

## Seat map

```sql
SELECT id,section,row_label,seat_number,price,status::text
FROM seats WHERE event_id=:'id';
```

```text
# Before
Index Scan using idx_seats_event_status on seats (actual time=0.003..0.086 rows=500 loops=1)
  Index Cond: (event_id = 'd088d888-c393-4cd3-aa97-f8e92e22fb3d'::uuid)
  Buffers: shared hit=9
Planning Time: 0.018 ms
Execution Time: 0.104 ms
```

```text
# After
Index Scan using idx_seats_event_status on seats (actual time=0.004..0.085 rows=500 loops=1)
  Index Cond: (event_id = 'd088d888-c393-4cd3-aa97-f8e92e22fb3d'::uuid)
  Buffers: shared hit=9
Planning Time: 0.017 ms
Execution Time: 0.104 ms
```

## Expiry batch

```sql
SELECT id FROM orders WHERE status='PENDING'::text::order_status
AND expires_at <= now() ORDER BY id LIMIT 500;
-- Shipped query
SELECT id FROM orders WHERE status='PENDING'::text::order_status
AND expires_at <= now() ORDER BY expires_at LIMIT 500;
```

```text
# Before
Limit (actual time=0.160..0.203 rows=400 loops=1)
  Buffers: shared hit=321
  ->  Sort (actual time=0.160..0.177 rows=400 loops=1)
        Sort Key: id
        Sort Method: quicksort  Memory: 34kB
        Buffers: shared hit=321
        ->  Index Scan using idx_orders_status_expires_at on orders (actual time=0.011..0.111 rows=400 loops=1)
              Index Cond: ((status = ('PENDING'::cstring)::order_status) AND (expires_at <= now()))
              Buffers: shared hit=321
Planning Time: 0.027 ms
Execution Time: 0.218 ms
```

```text
# After
Limit (actual time=0.007..0.136 rows=400 loops=1)
  Buffers: shared hit=321
  ->  Index Scan using idx_orders_status_expires_at on orders (actual time=0.006..0.109 rows=400 loops=1)
        Index Cond: ((status = ('PENDING'::cstring)::order_status) AND (expires_at <= now()))
        Buffers: shared hit=321
Planning Time: 0.021 ms
Execution Time: 0.155 ms
```

Prisma supplied `ORDER BY id` for `take: 500`. Explicitly ordering by expiry lets the existing status/expiry index return the oldest holds first, removing a 34 kB sort. With more than 500 due, batch membership can change. The same conditional transaction still releases only pending orders.

## Index experiments

After the paired runs, add these candidates together in the same transaction. Warm up once and repeat the shipped queries 11 times. Roll back all fixture data and candidate indexes.

```sql
CREATE INDEX trial_count ON seats(event_id) WHERE status='AVAILABLE';
CREATE INDEX trial_map ON seats(event_id) INCLUDE(id,section,row_label,seat_number,price,status);
CREATE INDEX trial_expiry ON orders(expires_at) INCLUDE(id) WHERE status='PENDING';
-- Repeat EXPLAIN ANALYZE here
ROLLBACK;
```

```text
Limit (actual time=0.138..0.139 rows=1 loops=1)
  Buffers: shared hit=15
  ->  Nested Loop Left Join (actual time=0.138..0.138 rows=1 loops=1)
        Buffers: shared hit=15
        ->  Seq Scan on events e (actual time=0.004..0.004 rows=1 loops=1)
              Filter: ((id = 'd088d888-c393-4cd3-aa97-f8e92e22fb3d'::uuid) AND (status = ('PUBLISHED'::cstring)::event_status))
              Buffers: shared hit=1
        ->  GroupAggregate (actual time=0.133..0.133 rows=1 loops=1)
              Buffers: shared hit=14
              ->  Index Only Scan using trial_map on seats (actual time=0.005..0.114 rows=500 loops=1)
                    Index Cond: (event_id = 'd088d888-c393-4cd3-aa97-f8e92e22fb3d'::uuid)
                    Filter: (status = ('AVAILABLE'::cstring)::seat_status)
                    Heap Fetches: 500
                    Buffers: shared hit=14
Planning Time: 0.094 ms
Execution Time: 0.150 ms
```

```text
Index Only Scan using trial_map on seats (actual time=0.006..0.115 rows=500 loops=1)
  Index Cond: (event_id = 'd088d888-c393-4cd3-aa97-f8e92e22fb3d'::uuid)
  Heap Fetches: 500
  Buffers: shared hit=14
Planning Time: 0.019 ms
Execution Time: 0.133 ms
```

```text
Limit (actual time=0.008..0.147 rows=400 loops=1)
  Buffers: shared hit=321
  ->  Index Scan using idx_orders_status_expires_at on orders (actual time=0.008..0.119 rows=400 loops=1)
        Index Cond: ((status = ('PENDING'::cstring)::order_status) AND (expires_at <= now()))
        Buffers: shared hit=321
Planning Time: 0.026 ms
Execution Time: 0.165 ms
```

The covering seat index increased buffer hits and still required 500 heap fetches. Neither partial index was selected with the Prisma enum casts on this fixture. No new index justified its write cost, so no schema migration ships. Recheck with production distributions and visibility map coverage.
