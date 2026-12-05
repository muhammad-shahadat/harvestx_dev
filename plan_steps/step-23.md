# HarvestX: Step 23 only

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


## Step 23 build row (section 17)

| # | Build | Test | Endpoints |
|---|---|---|---|
| 23 | Dashboards, support, reconciliation, reports and CSV | Each permission sees only its sections. | **§11.1:** GET `/dashboards/farmer`; GET `/dashboards/buyer`; GET `/dashboards/admin`; GET `/dashboards/logistics`; GET `/dashboards/general`. **§11.4:** POST, GET `/support-requests`; GET `/support-requests/:id`; GET `/support-requests/:id/attachments/:attachment_id`; POST `/support-requests/:id/messages`; GET `/admin/support-requests`; PATCH `/admin/support-requests/:id`. **§11.5:** GET, POST `/admin/reconciliation-items`; POST `/admin/reconciliation-items/:id/resolve`; GET `/admin/reports-export/orders`; GET `/admin/reports-export/payments`; GET `/admin/reports-export/refunds`; GET `/admin/reports-export/payouts`; GET `/admin/reports-export/orders-by-district-crop` |

## Endpoint rows for step 23


### 11.1 Dashboards

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/dashboards/farmer` | Farmer | FR-35a | `listings`, `conversations`, `orders`, `payouts`, `demand_requests`, `demand_offers` | — | | 23 |
| GET | `/dashboards/buyer` | Buyer | FR-35b | `conversations`, `orders`, `payments`, `shipments`, `demand_requests`, `demand_offers` | — | | 23 |
| GET | `/dashboards/admin` | Admin | FR-35c | `role_applications`, `listing_photos`, `reports`, `complaints`, `refunds`, `payouts`, `reconciliation_items`, `aggregation_pools` | — | Only sections the admin has permission for. | 23 |
| GET | `/dashboards/logistics` | Staff(logistics) | FR-35d | `orders`, `shipments`, `delivery_runs`, `notifications` | — | | 23 |
| GET | `/dashboards/general` | GU | FR-35e | `users`, `role_applications` | — | | 23 |

### 11.4 Notifications and support

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| POST | `/support-requests` | Any +RL | FR-37c | `orders`, `conversations` | `support_requests`, `support_messages`, `attachments`, `support_message_attachments` | Linked order or chat must be the caller's. | 23 |
| GET | `/support-requests` | Any | FR-37d | `support_requests` | — | Paged, own. | 23 |
| GET | `/support-requests/:id` | Owner, Admin(reports) | FR-37d | `support_requests`, `support_messages`, `support_message_attachments` | — | | 23 |
| GET | `/support-requests/:id/attachments/:attachment_id` | Owner, Admin(reports) | FR-37d, FR-40d | `support_message_attachments`, `attachments` | — | Signed URL. | 23 |
| POST | `/support-requests/:id/messages` | Owner, Admin(reports) +RL | FR-37d | `support_requests` | `support_messages`, `attachments`, `support_message_attachments`, `support_requests`, `notifications` | `is_staff` set by the server. | 23 |
| GET | `/admin/support-requests` | Admin(reports) | FR-37d | `support_requests` | — | Paged queue. | 23 |
| PATCH | `/admin/support-requests/:id` | Admin(reports) | FR-37d | `support_requests` | `support_requests`, `audit_entries`, `notifications` | Status and assignee. | 23 |

### 11.5 Audit, reconciliation and reports

| Method | Path | Who | FR | Reads | Writes | Note | Step |
|---|---|---|---|---|---|---|---|
| GET | `/admin/reconciliation-items` | Admin(reconciliation) | FR-35c, FR-38c | `reconciliation_items`, `payments`, `refunds`, `payouts` | — | Paged. | 23 |
| POST | `/admin/reconciliation-items` | Admin(reconciliation) | FR-38c | `payments`, `refunds`, `payouts` | `reconciliation_items`, `audit_entries` | Record a mismatch with the provider. | 23 |
| POST | `/admin/reconciliation-items/:id/resolve` | Admin(reconciliation) | FR-38c | `reconciliation_items` | `reconciliation_items`, `audit_entries` | Note required. | 23 |
| GET | `/admin/reports-export/orders` | Admin(reconciliation) | FR-38d | `orders`, `order_snapshots` | — | `from`, `to` (Dhaka dates), `format=json` or `csv`. | 23 |
| GET | `/admin/reports-export/payments` | Admin(reconciliation) | FR-38d | `payments`, `orders` | — | Same parameters. | 23 |
| GET | `/admin/reports-export/refunds` | Admin(reconciliation) | FR-38d | `refunds`, `orders` | — | Same. | 23 |
| GET | `/admin/reports-export/payouts` | Admin(reconciliation) | FR-38d | `payouts`, `orders` | — | Same. | 23 |
| GET | `/admin/reports-export/orders-by-district-crop` | Admin(reconciliation) | FR-38d | `orders`, `order_snapshots`, `listings`, `districts`, `crops` | — | Same. CSV cells must be escaped against formula injection. | 23 |

## Decisions mentioned above

| # | Topic | Decision |
|---|---|---|
| 19 | Orders of a withdrawn farmer (FR-3h) | For orders in progress, check that the user is that order's farmer, not that their current role is `farmer`. An unanswered `requested` order is not in progress: a withdrawn farmer may only reject it or let it expire. Anyone with an order or settlement still awaiting payment may also use `/farmers/me/payout-method`. |
