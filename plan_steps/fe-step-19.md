# FE-Step 19: Complaints and farmer settlement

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
| `/orders/:id/complaint` (sheet or page) | Buyer (own) | `POST /orders/:id/complaints` | Type (missing quantity, wrong crop, damage, spoilage, spec mismatch), description, evidence photos with progress. Only before the inspection ends. Enable "Report a problem" in FE-Step 18. |
| `/complaints`, `/complaints/:id` | Buyer, Farmer | `GET /complaints`, `GET /complaints/:id`, `GET /complaints/:id/evidence/:attachment_id`, `POST /complaints/:id/responses` | Thread of responses with attachments (signed links opened on click); farmer reply box; resolution shown when done. |
| order page, farmer settlement | Farmer (own) | `GET /orders/:id/settlement` | Product value, commission, deductions, net payable, held reason, payouts so far: all from the server. Explains that delivery and platform charges are not taken from the farmer. |

Tests: complaint form blocked after `inspection_ends_at`; settlement card shows the hold reason; evidence link is
fetched on click.
