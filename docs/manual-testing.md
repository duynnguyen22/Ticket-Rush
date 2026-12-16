# Manual testing checklist (Phase 1, Weeks 1–3)

Tick each box as you go. "→" is the expected result. Run the automated suite first (`cd api && pnpm test:all`); this list covers what you can see by hand.

## 0. Setup

- [x] `docker compose up -d` → `ticketrush-postgres` is running
- [x] `cd api && pnpm prisma db seed` → fresh data (this **wipes** existing rows, including test orders)
- [x] `cd api && pnpm start:dev` → API on http://localhost:3000
- [x] `cd web && pnpm dev` → web on http://localhost:3001

Seed accounts (password `TicketRush#2026`, or `SEED_PASSWORD` if set):

| Role | Email |
|---|---|
| ADMIN | `admin@ticketrush.test` |
| ORGANIZER | `organizer@ticketrush.test` |
| BUYER | `buyer@ticketrush.test` |

## 1. Health and Swagger

- [ ] `GET /health` → 200, database reported up
- [ ] Open http://localhost:3000/docs → Swagger UI, routes grouped by tag (auth, users, events, seats, orders…)
- [ ] `GET /docs-json` → OpenAPI JSON contains `/orders`
- [ ] In Swagger, **Authorize** with an access token → protected routes stop returning 401; reload the page → still authorized

## 2. Auth (`/auth`)

- [ ] `POST /auth/register` with a new email + 8+ char password → 201, role BUYER, no password hash in the response
- [ ] Register the same email again, also in different casing → 409 "Email is already registered"
- [ ] Register with a 7-char password or a bad email → 400 with `details`
- [ ] Register with an extra field such as `"role": "ADMIN"` → 400 (unknown fields are rejected, so you can't pick your own role)
- [ ] `POST /auth/login` correct → 200, `accessToken` in body, `refresh_token` cookie (HttpOnly, Path=/auth)
- [ ] Login with a wrong password, and with an unknown email → both 401 "Invalid email or password" (same message, so attackers can't probe emails)
- [ ] `POST /auth/refresh` with the cookie → 200, new access token, cookie value changes
- [ ] Replay the **old** refresh cookie → 401 "Refresh token reuse detected"; then the newest cookie is rejected too (whole family revoked)
- [ ] `POST /auth/logout` → cookie cleared; `/auth/refresh` afterwards → 401
- [ ] Call a protected route with an expired or garbled token → 401

## 3. Users and roles (`/users`)

- [ ] `GET /users/me` without a token → 401
- [ ] `GET /users/me` as buyer → 200, own profile
- [ ] `PATCH /users/:id/role` as buyer or organizer → 403
- [ ] As admin, change the new user's role to ORGANIZER → 200; log in as that user again → new role in the token
- [ ] As admin, change your own role → 400 "Admins cannot change their own role"
- [ ] Admin with an unknown UUID → 404; a non-UUID id → 400; `"role": "KING"` → 400

## 4. Organizer events and seats

- [ ] `POST /events` as buyer → 403; without token → 401
- [ ] As organizer, create an event (venueId from the seed) → 201, status DRAFT
- [ ] `startsAt` in the past → 400 "startsAt must be in the future"; `endsAt` before `startsAt` → 400
- [ ] Unknown `venueId` → 400 (foreign key)
- [ ] `POST /events/:id/publish` with no seats → 409 "Add seats before publishing"
- [ ] `POST /events/:id/seats` with a few seats → 201
- [ ] Send the same seat (section/row/number) again → 409 (unique constraint)
- [ ] A seat with a negative price → 400
- [ ] `PATCH /events/:id` as a **different** organizer → 403 "You can only manage your own events"; as admin → allowed
- [ ] Publish → 200, status PUBLISHED; publish again → 409 "Only draft events can be published"
- [ ] Add seats after publishing → 409 "Seats can only be added to draft events"

## 5. Public catalog (no token needed)

- [ ] `GET /events` → only PUBLISHED, upcoming events, soonest first, each with `availableSeats`
- [ ] A DRAFT event does **not** appear in the list
- [ ] `GET /events/:id` for a DRAFT event → 404 (not 403, so it doesn't reveal the event exists)
- [ ] `GET /events/not-a-uuid` → 400
- [ ] `GET /events/:id/seats` → sorted A-1-1, A-1-2 … A-1-10 (row 2 before row 10), prices as numbers

## 6. Orders (`POST /orders`)

- [ ] Without token → 401; as organizer or admin → 403
- [ ] As buyer, 2 available seats → 201, status PAID, `totalAmount` = sum of prices, one line per seat
- [ ] Those seats now show SOLD in `/events/:id/seats`, and `availableSeats` dropped by 2
- [ ] Buy one of the same seats again → 409 "One or more seats are no longer available"
- [ ] Unknown seat UUID → 404; seats from two events → 400; seats of a DRAFT event → 409 "This event is not on sale"
- [ ] `seatIds: []`, 11 seats, duplicate ids, or a non-UUID → 400

## 7. Web app (http://localhost:3001)

- [ ] Home lists published events with venue, date and seats left; a sold-out event says "Sold out"
- [ ] Open an event → seat grid with legend; SOLD seats are grey and not clickable
- [ ] Logged out: side panel says "Log in to buy tickets" → login page → after login you land back on the same event
- [ ] Wrong password → error message on the form, no redirect
- [ ] Header shows your email and **Logout**; after logout it shows **Login** again
- [ ] Select seats → list and total update; click again → deselects; an 11th seat → "up to 10 seats" message
- [ ] **Buy** → "Order confirmed (PAID)" with order id, seats, total → "Back to seat map" shows them SOLD
- [ ] Stale map: select a seat, buy it in Postman/Swagger, then click Buy in the browser → "seat was just taken", map refreshes, selection cleared
- [ ] Log in as organizer and try to buy → "Only buyer accounts can buy tickets."
- [ ] `/events/<random-uuid>` → 404 page
- [ ] Stop the API, reload home → friendly "Unable to load events" message, no crash
- [ ] Keyboard: Tab to a seat, Enter/Space selects it; focus ring visible

## 8. The known bug (on purpose until Week 5)

Two buyers can get the same seat if both pass the check before either writes (`orders.service.ts`). You can't reliably hit it by clicking; fire parallel requests instead:

```bash
# set TOKEN (buyer access token) and SEAT (an AVAILABLE seat id) first
for i in 1 2 3 4 5; do
  curl -s -o /dev/null -w "%{http_code}\n" -X POST localhost:3000/orders \
    -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
    -d "{\"seatIds\":[\"$SEAT\"]}" &
done; wait
```

- [ ] Count the `201`s. More than one = oversell reproduced. Confirm in the DB:
  `docker exec ticketrush-postgres psql -U ticketrush -c "select count(*) from order_items where seat_id = '<SEAT>'"`
- [ ] Note the result in `docs/log.md`. The full measurement (1,000 buyers → 100 seats) is `loadtest/run-oversell.sh`; see "Bug: overselling" in the README.

## 9. Database spot checks (pgAdmin or psql)

- [ ] `users.password_hash` starts with `$2` (bcrypt), never plain text
- [ ] `refresh_tokens.token_hash` is 64 hex chars (SHA-256), never the raw token
- [ ] After a purchase: `orders` row PAID, matching `order_items`, seats SOLD
