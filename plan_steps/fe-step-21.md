# FE-Step 21: Buyer home and the demand board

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
| `/buyer` | Buyer | `GET /dashboards/buyer` | Replaces the temporary redirect. Stat cards the payload supports: orders awaiting payment (`orders.counts.awaiting_payment`), in delivery (`deliveries.counts`), unread chats (`conversations.unread_count`), demand requests (`demand_requests.counts`), payments by status (`payments.totals`). Charts from counts: orders by status, payments by status. Short lists; "Post a demand request" call to action. Not built: "to accept" (no count by acceptance status). |
| `/buyer/demand-requests` | Buyer | `GET /buyers/me/demand-requests` | Mine, with offer counts and status. |
| `/buyer/demand-requests/new` | Buyer | `POST /demand-requests`, `GET /crops`, `GET /units` | Crop, quantity and unit, target price (optional), location, required by (not before Dhaka today), notes (masking note). |
| `/buyer/demand-requests/:id` | Owner | `GET /demand-requests/:id`, `GET /demand-requests/:id/offers`, `POST /demand-requests/:id/close`, `POST /conversations`, `GET /demand-offers/:id` | Request details; offers list (farmer public name, price, quantity, linked listing); "Chat" (starts a chat from the offer, which locks it); "Order" when the offer has a listing → `/orders/new?offer=:id`; close request. |
| `/farmer/demand-board` | Farmer | `GET /demand-requests` | Open requests: crop, quantity, place, required by, business name and type. Filters district and crop. |
| `/farmer/demand-board/:id` | Farmer | `GET /demand-requests/:id`, `POST /demand-requests/:id/offers`, `POST /reports` | Details and "Make an offer" (price, quantity, unit, note, optional own approved listing). |
| `/farmer/offers` | Farmer | `GET /farmers/me/demand-offers`, `GET /demand-offers/:id`, `PATCH /demand-offers/:id`, `POST /demand-offers/:id/withdraw`, `PUT /demand-offers/:id/listing` | Mine with status; edit or withdraw while active; link a listing when locked and none is linked. |

Tests: one live offer per request (second offer button hidden, and the 409 handled); "Order" only when a listing is
linked.
