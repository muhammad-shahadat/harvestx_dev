# HarvestX: Step 22 only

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


## Step 22 build row (section 17)

| # | Build | Test | Endpoints |
|---|---|---|---|
| 22 | Price gap and savings | Missing input gives "No recent data". | **Module 13:** GET `/price-gaps`; GET `/crops/:id/price-gap` |

## Endpoint rows for step 22


## Module 13: Demand and Savings Insight (FR-41, FR-42)

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/price-gaps` | Any | FR-42a, FR-42b, FR-42f, FR-42g, FR-42i | `current_price_entries`, `live_listings`, `units`, `crops`, `markets`, `current_business_settings` | — | Paged by crop. Farm-gate, Dhaka retail, HarvestX median per kg. | 22 |
| GET | `/crops/:id/price-gap` | Any | FR-34f, FR-42a, FR-42b, FR-42c, FR-42d, FR-42f, FR-42g, FR-42h, FR-42i | same | — | `quantity_kg` optional. Returns assumptions, sources, dates, `is_estimate`. No earnings if any input is missing. All math in SQL. | 22 |

## Decisions mentioned above

| # | Topic | Decision |
|---|---|---|
| 19 | Orders of a withdrawn farmer (FR-3h) | For orders in progress, check that the user is that order's farmer, not that their current role is `farmer`. An unanswered `requested` order is not in progress: a withdrawn farmer may only reject it or let it expire. Anyone with an order or settlement still awaiting payment may also use `/farmers/me/payout-method`. |
