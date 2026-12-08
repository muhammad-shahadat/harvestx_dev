# FE-Step 6: Admin applications (approval)

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 5, 6 and 7.

Built here, early, so that farmer and buyer flows can be tested through the UI instead of Postman. Needs `StaffLayout`
and guards from step 3. The sidebar shows only the item built so far; later steps add theirs.

Screens (in `StaffLayout`):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/admin/applications` | Admin(approvals) | `GET /admin/applications` | Queue, filters status and kind. |
| `/admin/applications/:id` | Admin(approvals) | `GET /admin/applications/:id`, `GET /admin/applications/:id/documents/:attachment_id`, `POST /admin/applications/:id/approve`, `POST /admin/applications/:id/reject`, `POST /admin/applications/:id/request-correction` | Details, mobile, documents opened through short-lived links (never cached); approve (confirm), reject and request correction (`ReasonDialog`). |

Also set the temporary redirects from section 3: `/admin` → `/admin/applications`, `/farmer` → `/farmer/listings`,
`/buyer` → `/browse`.

Tests: approve and reject buttons disabled while pending; reason required for reject and request correction; document
links are fetched on click, not stored in the query cache.

Check by hand: apply as a farmer (step 5) → approve here → the farmer sees the role change (the `application.approved`
notification or a reload) and lands on `/farmer/listings`; the same for a buyer landing on `/browse`.
