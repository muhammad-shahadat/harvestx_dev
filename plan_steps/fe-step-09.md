# FE-Step 9: Farmer listings: create wizard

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
| `/farmer/listings/new` | Farmer | `POST /listings`, `PATCH /listings/:id/content`, `PATCH /listings/:id`, `GET /listing-upload-rules`, `POST /listings/:id/photos`, `DELETE /listings/:id/photos/:photo_id`, `POST /listings/:id/submit`, `GET /crops`, `GET /units` | Stepper: 1 crop, variety, description (masking note) → creates the draft once; 2 quantity, unit (fixed after first submit), minimum order, price, grade, harvest date, location, packaging; 3 photos: camera or gallery, check type, size and count against `GET /listing-upload-rules`, compress with `browser-image-compression` (`preserveExif: true` so GPS and time reach the server), progress bar per file with retry, AI result badge per photo (read only, from the upload response), delete; 4 review and submit. A flagged AI result never blocks submit; explain that review may take longer. |

Build the photo part as a reusable `ListingPhotoManager` component; FE-Step 10 adds reorder, recheck and send to
review to it and reuses it on the edit page. Enable the "New listing" button on `/farmer/listings` (FE-Step 8).

Tests: step 1 creates the draft once (no duplicate on double click); photo over the size limit refused before upload;
wrong type refused; submit sends nothing the validator does not accept.
