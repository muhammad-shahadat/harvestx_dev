# HarvestX: Step 19 only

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


## Step 19 build row (section 17)

| # | Build | Test | Endpoints |
|---|---|---|---|
| 19 | Acceptance, complaints, auto-accept job | Complaint after the window refused. | **§8.4:** POST `/orders/:id/accept-delivery`; POST `/orders/:id/complaints`; GET `/complaints`; GET `/complaints/:id`; GET `/complaints/:id/evidence/:attachment_id`; POST `/complaints/:id/responses`; GET `/admin/complaints`; POST `/admin/complaints/:id/resolve`. **§15:** job "Auto-accept delivery" |

## Endpoint rows for step 19


### 8.4 Acceptance and complaints

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| POST | `/orders/:id/accept-delivery` | Buyer (own) | FR-30b, FR-30g, FR-31d, FR-31g, FR-31h | `orders`, `order_snapshots`, `pickup_records`, `quantity_adjustments`, `refunds`, `complaints` | `orders`, `order_status_history`, `settlements`, `notifications` | Within the inspection period. | 19 |
| POST | `/orders/:id/complaints` | Buyer (own) +RL | FR-30c, FR-30h, FR-14f | `orders` | `complaints`, `attachments`, `complaint_attachments`, `orders`, `order_status_history`, `notifications` | Before `inspection_ends_at`. Evidence uploaded first. | 19 |
| GET | `/complaints` | Buyer, Farmer | FR-30f | `complaints`, `orders` | — | Paged, own. | 19 |
| GET | `/complaints/:id` | Party | FR-30e, FR-30f | `complaints`, `complaint_responses`, `complaint_attachments` | — | | 19 |
| GET | `/complaints/:id/evidence/:attachment_id` | Party, Admin(refunds) | FR-30c, FR-30e, FR-40d | `complaint_attachments`, `attachments`, `complaints` | — | Signed URL. | 19 |
| POST | `/complaints/:id/responses` | Party, Admin(refunds) +RL † | FR-30e | `complaints` | `complaint_responses`, `attachments`, `complaint_attachments`, `complaints`, `notifications` | Farmer reply sets `farmer_responded`. | 19 |
| GET | `/admin/complaints` | Admin(refunds) | FR-30f, FR-35c | `complaints`, `orders` | — | Paged queue. | 19 |
| POST | `/admin/complaints/:id/resolve` | Admin(refunds) | FR-30f, FR-30h, FR-31d, FR-31g, FR-36h, FR-37a | `complaints`, `orders`, `order_snapshots`, `payments`, `refunds` | `complaints`, `refunds`, `settlements`, `orders`, `order_status_history`, `audit_entries`, `notifications` | Outcome and reason. Refund outcomes create a `requested` refund. | 19 |

## Jobs

| Job | Effect | FR | Step |
|---|---|---|---|
| Auto-accept delivery | `auto_accepted`; create eligible settlement | FR-30d, FR-31g | 19 |

## Decisions mentioned above

| # | Topic | Decision |
|---|---|---|
| 19 | Orders of a withdrawn farmer (FR-3h) | For orders in progress, check that the user is that order's farmer, not that their current role is `farmer`. An unanswered `requested` order is not in progress: a withdrawn farmer may only reject it or let it expire. Anyone with an order or settlement still awaiting payment may also use `/farmers/me/payout-method`. |
