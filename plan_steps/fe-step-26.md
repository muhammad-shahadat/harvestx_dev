# FE-Step 26: Admin orders, refunds, complaints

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
| `/admin/orders` | Admin(user_management, refunds, payouts, reconciliation or reports) | `GET /admin/orders` | Filters the server accepts: `status`, `payment_status`, `user_id` (buyer or farmer) and an exact `order_number` search; row → detail. Rows show buyer, farmer, status badges, `subtotal` and `total_payable`. |
| `/admin/orders/:id` | same | `GET /admin/orders/:id`, `POST /admin/orders/:id/cancel`, `GET /orders/:id/payments`, `GET /orders/:id/invoices`, `GET /invoices/:id/download`, `GET /orders/:id/settlement` | Full oversight view with history; cancel (user_management) for suspended or banned users' orders. |
| `/admin/cancellation-requests` | Admin(refunds) | `GET /admin/cancellation-requests`, `POST /admin/cancellation-requests/:id/approve`, `POST /admin/cancellation-requests/:id/reject` | Approve asks for the refund amount (shows what was paid). |
| `/admin/refunds` | Admin(refunds) | `GET /admin/refunds`, `POST /admin/refunds`, `POST /admin/refunds/:id/approve`, `POST /admin/refunds/:id/process` | Tabs by status; create refund (amount, reason, category, affects product value); process shows the server result. |
| `/admin/late-payments` | Admin(refunds) | `GET /admin/late-payments`, `POST /admin/payments/:id/reinstate` | Reinstate fails clearly when stock is short. |
| `/admin/complaints` | Admin(refunds) | `GET /admin/complaints`, `GET /complaints/:id`, `GET /complaints/:id/evidence/:attachment_id`, `POST /complaints/:id/responses`, `POST /admin/complaints/:id/resolve` | Queue; detail with both sides and evidence; resolve with outcome (rejected, adjustment, partial refund, full refund), amount where needed, and reason. |

Tests: every money action's confirm dialog shows the amount; process refund is not retried on error; the order
search sends `order_number` exactly.
