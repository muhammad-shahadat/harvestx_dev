# FE-Step 11: Chat, reports, blocks, live updates

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 5, 6 and 9.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/chats` | Buyer, Farmer | `GET /conversations` | Paged list with other party's public name, listing or offer title, last message, unread count. |
| `/chats/:id` | Party | `GET /conversations/:id`, `GET /conversations/:id/messages`, `POST /conversations/:id/messages`, `POST /conversations/:id/read`, `GET /conversations/:id/order-draft`, `POST /reports`, `PUT /users/me/blocks/:user_id` | Header with the listing card; messages arrive newest first (reverse them, newest at the bottom), "load older" by `next_cursor`; send with pending state (optimistic); when `was_masked` is true show "Contact details were hidden. Keep contact inside HarvestX."; mark read when opened and on new messages; buyer button "Make an order" → `/orders/new?conversation=:id` (FE-Step 12 reads the draft); menu: report message or user, block user. |
| listing page | Buyer | `POST /conversations` | "Chat with farmer" now works: create or reuse the thread, then open it. |
| `/account/blocks` | Any | `GET /users/me/blocks`, `DELETE /users/me/blocks/:user_id` | List with unblock. |
| `/account/reports` | Any | `GET /users/me/reports` | My reports with status and outcome. |

Socket (client from step 2): `message.created` appends to the open thread and bumps the list; `notification.created`
from step 5 keeps running.

Tests: a socket message is added once even if the HTTP refetch also returns it; masked notice shown; blocked user's
send error (`CHAT_BLOCKED`) shown; cursor pages are joined in the right order.
