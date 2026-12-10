# FE-Step 12: Orders: create and list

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
| `/orders/new?listing=&conversation=&offer=` | Buyer | `GET /listings/:id`, `GET /conversations/:id/order-draft`, `GET /demand-offers/:id/order-draft`, `GET /users/me/addresses`, `GET /listings/:id/delivery-check`, `GET /policies`, `POST /orders` | Prefill from the chat or offer draft; quantity in the listing's unit, proposed price per unit, delivery address with live delivery check, requested delivery date (not before Dhaka today), note. Summary shows the server's numbers only after creation; before that it shows "Total is calculated after you send". Unsupported route (`ROUTE_NOT_SUPPORTED`) → clear message. `POLICIES_NOT_PUBLISHED` → "Ordering opens soon" message. After a successful create go to `/orders` with a success toast (FE-Step 13 changes this to the new order's page). |
| `/orders` | Buyer, Farmer | `GET /orders` | The server filters by one `order_status` only, so each tab is one status: All, Requested (`requested`), Awaiting payment (`awaiting_payment`), Confirmed (`confirmed`), Completed (`completed`), Cancelled (`cancelled`), and an "Other" select for `changes_proposed`, `awaiting_aggregation`, `cancellation_requested`, `rejected`, `expired`. The tab is kept in the URL (`status=`). There is no "needs my action" tab (no multi-status filter); dashboard cards link to the matching status tab. Cards: order number, crop, quantity, other party's public name, status and payment badges, next step text. Money by role: the buyer sees `total_payable` (shown as "set after the delivery plan" when null); the farmer sees `subtotal`, labelled item value, never a total. |

Enable the "Order" button on the listing page (FE-Step 7) and the "Make an order" button in the chat (FE-Step 11). Cards
link to `/orders/:id` (built in FE-Step 13).

Tests: order form schema (date not in the past in Dhaka, quantity above the listing minimum when the listing gives
one); each tab sends exactly one `status` value; the farmer's card shows `subtotal` and never a total; buyer card with a
null total shows the placeholder.
