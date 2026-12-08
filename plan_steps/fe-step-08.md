# FE-Step 8: Farmer listings: list and detail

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
| `/farmer/listings` | Farmer | `GET /farmers/me/listings`, `GET /dashboards/farmer` | One paged list (the server accepts paging only). Status tabs (all, live, pending, drafts, needs changes, paused, archived) filter the cards of the current page on the client; each tab shows its count from `GET /dashboards/farmer` (`listings.counts`), and an empty filtered page says "none on this page" and points to the other pages when `total_pages` > 1. Cards with photo, crop, price, stock, status badge, "pending changes" marker; quick actions. "New listing" button, shown disabled until FE-Step 9. |
| `/farmer/listings/:id` | Owner | `GET /farmers/me/listings/:id`, `POST /listings/:id/pause`, `POST /listings/:id/resume`, `POST /listings/:id/archive`, `POST /listings/:id/stock-adjustments`, `GET /listings/:id/stock-movements` | Live version and pending version side by side when both exist; review reasons; AI results (read only here); actions by status; stock adjust dialog (signed delta, reason); stock movement history (cursor list). "Edit" button, shown disabled until FE-Step 10. |

Tests: status tab filters the loaded cards and shows the dashboard count; pause, resume and archive buttons follow the
listing status; stock adjustment sends a signed string delta and a reason.
