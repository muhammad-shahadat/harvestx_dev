# FE-Step 20: Farmer home and payouts

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 1, 5, 6 and 7.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/farmer` | Farmer | `GET /dashboards/farmer` | Replaces the temporary redirect. Stat cards the payload supports: new order requests (`orders.counts.requested`), live listings (`listings.counts.live`), unread chats (`inquiries.unread_count`), payouts by status (`payouts.totals`), demand offers (`demand_offers.counts`). Charts from counts: orders by status, listings by status, payout amount per status. Short lists from each section's `items` with "See all". Not built (see "Backend gaps (later)"): open demand requests nearby, monthly income. |
| `/farmer/payout-method` | Farmer † | `GET /farmers/me/payout-method`, `POST /farmers/me/payout-method` | Shows method type and last 4 digits with status; form to submit a new one (bank or mobile wallet fields from the validator); note that a new one replaces the old after verification. |
| `/farmer/payouts` | Farmer | `GET /farmers/me/payouts` | History table or cards: order, amount, status, reference, paid date. |

Tests: payout form schema; account number input never echoes after submit; the dashboard renders only the cards the
payload has.
