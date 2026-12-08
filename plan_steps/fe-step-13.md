# FE-Step 13: Orders: detail, accept, reject, cancel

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
| `/orders/:id` | Party | `GET /orders/:id`, `GET /orders/:id/history`, `GET /orders/:id/policies`, `GET /orders/:id/aggregation` | Header with number and badges; sections: items and price (server numbers; buyer sees charges and total, farmer sees `subtotal` and the pickup window), delivery (buyer sees charge and window), aggregation progress, `Timeline` from history (cursor list), policies used. Action panel by role and status (below). Later steps add sections to this page. After a successful create (FE-Step 12) go here. |
| action: farmer accept | Farmer (own) | `POST /orders/:id/accept` | Dialog listing the three policy versions with links; checkbox "I have read these"; sends the acknowledged versions. |
| action: farmer reject | Farmer (own) | `POST /orders/:id/reject` | `ReasonDialog`, reason optional. |
| action: cancel before payment | Party | `POST /orders/:id/cancel` | Confirm dialog; `USE_REJECT` for the farmer → hint to use Reject. |

Order panel data sources. `GET /orders/:id` does not carry everything the panel needs; read the rest like this:

| The panel needs | Read from | Field |
|---|---|---|
| Role, statuses, deadlines, `snapshot_version`, proposed change | `GET /orders/:id` | `my_role`, `order_status`, `payment_status`, `delivery_status`, `acceptance_status`, `acceptance_deadline_at`, `inspection_ends_at`, `payment_deadline_at`, `change_confirm_deadline_at`, `aggregation_deadline_at`, `snapshot_version`, `pending_change` |
| Other party | `GET /orders/:id` | `counterpart` (public profile only) |
| Money | `GET /orders/:id` | buyer: `subtotal`, `platform_charge`, `delivery_charge`, `discount`, `total_payable`; farmer: `subtotal`, `commission_rate` (no total) |
| A cancellation request already pending | `GET /orders/:id` | `order_status === 'cancellation_requested'`; a second `POST /orders/:id/cancellation-requests` returns 409 with a message, show it |
| An open payment attempt | `GET /orders/:id/checkout` (buyer, only while `order_status` is `awaiting_payment`) | `payment_in_progress`, `enabled`, `blocked_reasons` |
| Pending quantity adjustment and the buyer's decision | `GET /orders/:id/pickup-record` (when `payment_status` is not `unpaid`) | `quantity_adjustment.id`, `.buyer_decision`, `.extra_charge` (null when none) |
| The shortfall question | `GET /orders/:id/aggregation` | `shortfall.can_choose`, `shortfall.answer_by` |
| Policy versions to acknowledge | `GET /orders/:id/policies` | versions per kind |

The panel decides what to show from role, `order_status`, `payment_status`, `delivery_status` and
`acceptance_status`; the server still refuses anything not allowed, and its 409 message is shown. Write the panel as
one pure function `getOrderActions({ order, checkout, pickupRecord, aggregation })` that returns the allowed actions,
so it can be tested as a table.

Tests: `getOrderActions` returns the right actions for each status and role (table-driven); accept sends the policy
versions; the farmer's order page shows `subtotal` and no total; a `cancellation_requested` order hides the cancel
action.
