# HarvestX: Step 20 only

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


## Step 20 build row (section 17)

| # | Build | Test | Endpoints |
|---|---|---|---|
| 20 | Payout methods, settlements, payouts | Cap holds across settlement versions; held while a complaint is open; account-number reveal is audited and refused without `payouts`. | **Module 9:** GET, POST `/farmers/me/payout-method`; GET `/admin/payout-methods`; POST `/admin/payout-methods/:id/verify`; POST `/admin/payout-methods/:id/reject`; POST `/admin/payout-methods/:id/account-number-accesses`; GET `/admin/settlements`; GET `/orders/:id/settlement`; GET `/farmers/me/payouts`; GET, POST `/admin/payouts`; POST `/admin/payouts/:id/start-processing`; POST `/admin/payouts/:id/mark-paid`; POST `/admin/payouts/:id/mark-failed`; POST `/admin/payouts/:id/reverse` |

## Endpoint rows for step 20


## Module 9: Farmer Payout (FR-31, FR-32)

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/farmers/me/payout-method` | Farmer, or the farmer of an order or settlement still awaiting payment † | FR-31a, FR-31c | `payout_methods`, `orders`, `settlements` | — | Last 4 digits only. Own rows only (decision 19). | 20 |
| POST | `/farmers/me/payout-method` | Farmer, or the farmer of an order or settlement still awaiting payment +RL † | FR-31a, FR-31b, FR-40a | `payout_methods`, `orders`, `settlements` | `payout_methods`, `audit_entries` | Supersedes the old row first, then inserts a `pending_verification` one (decision 19). | 20 |
| GET | `/admin/payout-methods` | Admin(payouts) | FR-31b, FR-31c | `payout_methods`, `user_public_profiles` | — | Paged queue. | 20 |
| POST | `/admin/payout-methods/:id/verify` | Admin(payouts) | FR-31b, FR-36h | `payout_methods` | `payout_methods`, `audit_entries`, `notifications` | | 20 |
| POST | `/admin/payout-methods/:id/reject` | Admin(payouts) | FR-31b | `payout_methods` | `payout_methods`, `audit_entries`, `notifications` | | 20 |
| POST | `/admin/payout-methods/:id/account-number-accesses` | Admin(payouts) +RL | FR-31c, FR-32a, FR-36h, FR-40a | `payout_methods` | `audit_entries` | Returns the full account number (decision 6), the one exception to last-4 only. Reason required; refused for `superseded` rows. `Cache-Control: no-store`. Never log the number or put it in the audit entry. POST because it writes. | 20 |
| GET | `/admin/settlements` | Admin(payouts) | FR-31g, FR-35c | `settlements`, `orders`, `payouts`, `payout_methods` | — | Paged. Eligible, held, and due. | 20 |
| GET | `/orders/:id/settlement` | Farmer (own), Admin(payouts) † | FR-31d, FR-31e, FR-31h, FR-32e | `settlements`, `payouts` | — | Current statement and breakdown. No transport deduction. | 20 |
| GET | `/farmers/me/payouts` | Farmer | FR-32e, FR-35a | `payouts`, `settlements`, `orders` | — | Paged history. | 20 |
| GET | `/admin/payouts` | Admin(payouts) | FR-32b, FR-35c | `payouts` | — | Paged. | 20 |
| POST | `/admin/payouts` | Admin(payouts) | FR-31b, FR-31g, FR-32a, FR-32c, FR-32d | `settlements`, `payouts`, `payout_methods`, `complaints` | `payouts`, `orders`, `order_status_history`, `audit_entries`, `notifications` | Verified method and eligible settlement only. Lock the settlement. Cap on **all payouts of the order**, because the database cap counts one settlement version only. A retry sends `retry_of_id` and `reason`. | 20 |
| POST | `/admin/payouts/:id/start-processing` | Admin(payouts) | FR-32b, FR-32f | `payouts` | `payouts`, `orders`, `order_status_history`, `audit_entries`, `notifications` | | 20 |
| POST | `/admin/payouts/:id/mark-paid` | Admin(payouts) | FR-32a, FR-32b, FR-32f | `payouts` | same | `reference` and `paid_on` required. | 20 |
| POST | `/admin/payouts/:id/mark-failed` | Admin(payouts) | FR-32b, FR-32c, FR-32f | `payouts` | same | Reason required. | 20 |
| POST | `/admin/payouts/:id/reverse` | Admin(payouts) | FR-32b, FR-32c, FR-32f | `payouts` | same | Only from `paid`. Reason required. | 20 |

## Decisions mentioned above

| # | Topic | Decision |
|---|---|---|
| 6 | Paying a farmer | One audited endpoint reveals the full account number to `payouts` staff. Recorded in `CLAUDE.md`. |
| 19 | Orders of a withdrawn farmer (FR-3h) | For orders in progress, check that the user is that order's farmer, not that their current role is `farmer`. An unanswered `requested` order is not in progress: a withdrawn farmer may only reject it or let it expire. Anyone with an order or settlement still awaiting payment may also use `/farmers/me/payout-method`. |
