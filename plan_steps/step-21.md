# HarvestX: Step 21 only

Read this file and CLAUDE.md. Do not open API_PLAN.md or SRS.md. If something here is unclear, grep API_PLAN.md for that one
path instead of reading the whole file. Where this and schema.sql disagree, schema.sql wins.


## How to read the tables

- All paths are under `/api/v1`, except `/health` and `/ready`.
- JSON fields and query parameters are snake_case. Success and error shapes follow `CLAUDE.md`.
- **Paged** means `page` and `limit` (default 20, max 100). **Cursor** means a cursor on `id`.
- `/admin/...` paths are for administrators, `/logistics/...` paths for operations staff.
- Action paths such as `/accept` or `/pause` are state changes.
- **Step** is the build-order step (section 17) that first builds the row. Later steps may extend it, for example
  chats from offers (step 21) or aggregation on accept (step 14).

### Who

| Code | Meaning |
|---|---|
| Public | No login. |
| Any | Any logged-in user whose account may log in. |
| GU | General user. |
| Farmer | `role = farmer` with a `farmer_profiles` row. |
| Buyer | `role = buyer` with a `buyer_profiles` row. |
| Owner / Party | The record's owner, or the order's or chat's buyer or farmer. Anyone else gets 404. |
| Farmer (own) | On an order row: the order's farmer, whatever their current role (decision 19). Exception: accept and propose-changes act on a `requested` order, which is not in progress, so they also need `role = farmer`. |
| Buyer (own) | On an order row: the order's buyer. |
| † | A withdrawn farmer must still have access to this row (decision 19). |
| Admin(p) | Admin holding staff permission `p`. |
| Staff(p) | Admin or logistics operator holding permission `p`. |
| +Active | `requireActiveAccount`: suspended users are refused (FR-2e). |
| +RL | Rate limited (FR-40c). |

### Rules for every row

- Role, account status, permissions and ownership are enforced on the server for every request (FR-2b).
- Every authenticated request also reads `users` and `staff_permissions` (role, status, permissions). The
  Reads column does not repeat this.
- Writes are inserts or updates. Append-only tables only ever get inserts.
- Status history, stock movements, audit entries and notifications are written in the same transaction as the change.
- Every model query on user-owned data filters by the owner id from `req.user`, never from the request. Every such
  endpoint has a test that a different user gets 404.
- `—` means no table.


## Step 21 build row (section 17)

| # | Build | Test | Endpoints |
|---|---|---|---|
| 21 | Demand requests, offers, order from offer | Offers hidden from other farmers; one live offer. | **Module 13:** POST, GET `/demand-requests`; GET `/buyers/me/demand-requests`; GET `/demand-requests/:id`; POST `/demand-requests/:id/close`; POST, GET `/demand-requests/:id/offers`; GET `/farmers/me/demand-offers`; GET, PATCH `/demand-offers/:id`; POST `/demand-offers/:id/withdraw`; PUT `/demand-offers/:id/listing`; GET `/demand-offers/:id/order-draft`; POST `/admin/demand-requests/:id/remove`; POST `/admin/demand-offers/:id/remove`. **§15:** job "Expire demand requests" |

## Endpoint rows for step 21


## Module 13: Demand and Savings Insight (FR-41, FR-42)

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| POST | `/demand-requests` | Buyer +Active +RL | FR-4d, FR-14c, FR-41a, FR-41h | `crops`, `units`, `upazilas` | `demand_requests`, `masking_events` | Notes masked. `required_by` not before today in Dhaka. | 21 |
| GET | `/demand-requests` | Farmer | FR-41b | `demand_requests`, `buyer_profiles`, `crops`, `units` | — | Paged, open only. Business name and type, no contacts. | 21 |
| GET | `/buyers/me/demand-requests` | Buyer | FR-35b, FR-41d | `demand_requests`, `demand_offers` | — | Paged, with offer counts. | 21 |
| GET | `/demand-requests/:id` | Farmer, Owner | FR-41b, FR-41g | `demand_requests`, `buyer_profiles` | — | | 21 |
| POST | `/demand-requests/:id/close` | Owner | FR-41g | `demand_requests` | `demand_requests` | Chats and orders unaffected. | 21 |
| POST | `/demand-requests/:id/offers` | Farmer +Active +RL | FR-14c, FR-41c, FR-41g, FR-41h | `demand_requests`, `listings`, `units`, `user_blocks` | `demand_offers`, `masking_events`, `notifications` | One live offer per farmer per request. Linked listing must be own and approved. | 21 |
| GET | `/demand-requests/:id/offers` | Owner | FR-41d, FR-41f | `demand_offers`, `user_public_profiles`, `listings` | — | Paged. | 21 |
| GET | `/farmers/me/demand-offers` | Farmer | FR-35a, FR-41f | `demand_offers`, `demand_requests` | — | Paged. | 21 |
| GET | `/demand-offers/:id` | Offer's farmer or request's buyer | FR-41f | `demand_offers`, `demand_requests` | — | Others get 404. | 21 |
| PATCH | `/demand-offers/:id` | Owner +Active | FR-41c, FR-41h | `demand_offers`, `demand_requests` | `demand_offers`, `masking_events`, `notifications` | Only while `active` (not locked). | 21 |
| POST | `/demand-offers/:id/withdraw` | Owner | FR-41c | `demand_offers` | `demand_offers`, `notifications` | Only while `active`. | 21 |
| PUT | `/demand-offers/:id/listing` | Owner +Active | FR-19b, FR-41e | `demand_offers`, `listings` | `demand_offers`, `notifications` | Allowed when locked and no listing is linked yet. | 21 |
| GET | `/demand-offers/:id/order-draft` | Request's buyer | FR-19b, FR-41e | `demand_offers`, `demand_requests`, `listings`, `units` | — | Prefill for `POST /orders`. An offer in another unit is converted to the listing's unit through kg, in SQL (decision 12). | 21 |
| POST | `/admin/demand-requests/:id/remove` | Admin(listing_moderation) | FR-41i, FR-36h | `demand_requests` | `demand_requests`, `demand_offers`, `audit_entries`, `notifications` | | 21 |
| POST | `/admin/demand-offers/:id/remove` | Admin(listing_moderation) | FR-41i | `demand_offers` | `demand_offers`, `audit_entries`, `notifications` | | 21 |

## Jobs

| Job | Effect | FR | Step |
|---|---|---|---|
| Expire demand requests | `open` to `expired` | FR-41g | 21 |

## Decisions mentioned above

| # | Topic | Decision |
|---|---|---|
| 12 | Order units | An order uses the listing's unit. Offers in another unit are converted through kg. |
| 19 | Orders of a withdrawn farmer (FR-3h) | For orders in progress, check that the user is that order's farmer, not that their current role is `farmer`. An unanswered `requested` order is not in progress: a withdrawn farmer may only reject it or let it expire. Anyone with an order or settlement still awaiting payment may also use `/farmers/me/payout-method`. |
