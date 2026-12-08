# FE-Step 27: Admin payouts, reconciliation, reports, support

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/admin/payout-methods` | Admin(payouts) | `GET /admin/payout-methods`, `POST /admin/payout-methods/:id/verify`, `POST /admin/payout-methods/:id/reject`, `POST /admin/payout-methods/:id/account-number-accesses` | Queue with last 4 digits; "Show full number" asks for a reason, shows it in the dialog only, clears it on close, never cached. |
| `/admin/settlements` | Admin(payouts) | `GET /admin/settlements`, `GET /orders/:id/settlement` | Eligible, held and due; open the breakdown. |
| `/admin/payouts` | Admin(payouts) | `GET /admin/payouts`, `POST /admin/payouts`, `POST /admin/payouts/:id/start-processing`, `POST /admin/payouts/:id/mark-paid`, `POST /admin/payouts/:id/mark-failed`, `POST /admin/payouts/:id/reverse` | Create from a settlement (amount up to what the server says is available; retry sends `retry_of_id` and reason); lifecycle buttons by status; mark paid needs reference and date. |
| `/admin/reconciliation` | Admin(reconciliation) | `GET /admin/reconciliation-items`, `POST /admin/reconciliation-items`, `POST /admin/reconciliation-items/:id/resolve` | Open and resolved items; resolve needs a note. |
| `/admin/reports-export` | Admin(reconciliation) | `GET /admin/reports-export/orders`, `GET /admin/reports-export/payments`, `GET /admin/reports-export/refunds`, `GET /admin/reports-export/payouts`, `GET /admin/reports-export/orders-by-district-crop` | Pick report and Dhaka date range (max 366 days); the JSON answer is `{ from, to, items }`, unpaged, up to 50 000 rows: show only the first 200 rows in the table and say how many there are; charts (bar by district and crop, line by date) group the rows on the client; 422 `REPORT_TOO_LARGE` → "choose a shorter range"; "Download CSV" via blob. |
| `/admin/support` | Admin(reports) | `GET /admin/support-requests`, `PATCH /admin/support-requests/:id`, `GET /support-requests/:id`, `POST /support-requests/:id/messages` | Queue; detail with status and assignee; reply. |

Tests: revealed account number cleared when the dialog closes; CSV download uses the right query; payout action
buttons follow the status; the preview table caps at 200 rows.
