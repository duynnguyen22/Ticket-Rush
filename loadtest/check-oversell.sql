-- Oversell check: the database is the source of truth, not k6's response counts.
-- A correct system has at most one *active* order item per seat (released_at IS NULL:
-- cancelled and expired orders free the seat, Week 6). Run after a load test:
--   docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < loadtest/check-oversell.sql

\echo '== Orders vs seats =='
SELECT count(*)                           AS order_items,
       count(DISTINCT oi.seat_id)         AS seats_sold,
       count(*) - count(DISTINCT oi.seat_id) AS oversold
FROM order_items oi
WHERE oi.released_at IS NULL;

\echo '== How many orders each sold seat got =='
SELECT orders_for_seat, count(*) AS seats
FROM (SELECT count(*) AS orders_for_seat FROM order_items
      WHERE released_at IS NULL GROUP BY seat_id) per_seat
GROUP BY orders_for_seat
ORDER BY orders_for_seat;

\echo '== Worst seats =='
SELECT s.section || '-' || s.row_label || '-' || s.seat_number AS seat,
       count(*)                  AS orders,
       count(DISTINCT o.user_id) AS distinct_buyers
FROM order_items oi
JOIN orders o ON o.id = oi.order_id
JOIN seats s  ON s.id = oi.seat_id
WHERE oi.released_at IS NULL
GROUP BY s.id
HAVING count(*) > 1
ORDER BY orders DESC, seat
LIMIT 5;
