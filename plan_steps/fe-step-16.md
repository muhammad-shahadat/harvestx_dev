# FE-Step 16: Payments, invoices, refunds, cancellation after payment

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 5, 6 and 7.

Screens (sections and actions of the order page):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| order page, payments section | Buyer (own) | `GET /orders/:id/payments`, `GET /orders/:id/invoices`, `GET /invoices/:id/download`, `GET /orders/:id/refunds` | Payment attempts with status; invoices and receipts with "Open" (fetch as blob, open in a new tab, never render server HTML); refunds with status and amount. |
| order page, cancel after payment | Party | `POST /orders/:id/cancellation-requests` | `ReasonDialog`; the pending state is `order_status === 'cancellation_requested'`; a duplicate request returns 409, show its message; then shows "cancellation requested". |

Tests: invoice opens through a blob, not as inline HTML; payments list shows attempts in order; the cancel action is
hidden when the order is `cancellation_requested`.

Check by hand: the full happy path through the UI: order → accept → pay → pickup → delivery → accept (parts that
need staff screens use Postman until FE-Step 28).
