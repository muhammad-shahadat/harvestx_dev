# FE-Step 24: Admin moderation and reports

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
| `/admin/listings` | Admin(listing_moderation) | `GET /admin/listings` | Filters `status` and `has_pending_revision`. |
| `/admin/listings/:id` | Admin(listing_moderation) | `GET /admin/listings/:id`, `POST /admin/listing-revisions/:id/approve`, `POST /admin/listing-revisions/:id/reject`, `POST /admin/listing-revisions/:id/request-changes`, `POST /admin/listings/:id/remove` | Live and pending versions compared field by field (changed fields highlighted); photos with GPS presence and AI result labelled "automated check"; actions. |
| `/admin/flagged-images` | Admin(listing_moderation) | `GET /admin/flagged-images`, `POST /admin/listing-photos/:id/decision` | Grid of photos with AI result and crop; decision approved, replacement required or rejected (warns it rejects the listing). |
| `/admin/reports` | Admin(reports) | `GET /admin/reports` | Queue. |
| `/admin/reports/:id` | Admin(reports) | `GET /admin/reports/:id`, `POST /admin/reports/:id/start-review`, `POST /admin/reports/:id/resolve`, `POST /admin/conversations/:id/transcript-accesses` | Target shown (for a message, only that message); "Read full chat" asks for a reason and warns it is recorded (cursor list); resolve with outcome; links to user, listing or demand actions. |
| `/admin/masking-events` | Admin(reports) | `GET /admin/masking-events` | Counts per user, link to the user. |
| `/admin/demand` | Admin(listing_moderation) | `POST /admin/demand-requests/:id/remove`, `POST /admin/demand-offers/:id/remove` | Opened from reports or by id; remove with reason. |

Tests: approve and reject buttons disabled while pending; transcript reason required.
