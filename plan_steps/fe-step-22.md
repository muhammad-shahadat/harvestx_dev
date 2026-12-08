# FE-Step 22: Support

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 5, 6, 7 and 9.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/support` | Any | `GET /support-requests` | My requests with status. |
| `/support/new?order=&conversation=` | Any | `POST /support-requests` | Subject, category, message, optional link to one of my orders or chats, attachments. Also opened from the order page ("Get help"). |
| `/support/:id` | Owner | `GET /support-requests/:id`, `GET /support-requests/:id/attachments/:attachment_id`, `POST /support-requests/:id/messages` | Thread; staff replies marked "HarvestX support"; reply box with attachments. |

Also add the support link to `/account/suspended` (FE-Step 5) and to the result page text for late payments.

Tests: new request form schema; a staff message renders with the staff label.
