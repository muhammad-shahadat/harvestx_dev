# FE-Step 10: Farmer listings: edit and photo tools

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
| `/farmer/listings/:id/edit` | Owner | `PATCH /listings/:id`, `PATCH /listings/:id/content`, `POST /listings/:id/submit`, and the photo endpoints listed below the table | Two clear parts: "Changes that apply now" (quantity, minimum, price, grade, date) and "Changes that need review" (crop, variety, description, location, packaging, photos); the live version stays visible until approved. Submit for review when review fields changed. |

Extend `ListingPhotoManager` (FE-Step 9) for both the wizard and this page:
- drag to reorder: `PUT /listings/:id/photos/order`
- "Recheck" for a failed AI check: `POST /listings/:id/photos/:photo_id/recheck`
- "Send to review" for a mismatch: `POST /listings/:id/photos/:photo_id/send-to-review`

Enable the "Edit" button on the listing detail page (FE-Step 8).

Tests: immediate-field form sends only changed fields; reorder sends the new order; review-field change shows the
"needs review" notice and submit.
