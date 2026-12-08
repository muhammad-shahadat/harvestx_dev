# FE-Step 7: Browse, listing page, prices

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 5, 6 and 10.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/browse` | Any | `GET /listings`, `GET /districts`, `GET /districts/:id/upazilas`, `GET /crops` | Search box (`q`), filters district, upazila, crop; card grid (photo 4:3, crop name, variety, `PricePerUnit` or "price on request", quantity available, upazila and district, verified badge). Skeleton grid while loading. Filters and page in the URL. Mobile: filters in a sheet. |
| `/browse/upazila/:id` | Any | `GET /upazilas/:id/listings`, `GET /upazilas/:id/retail-prices` | Listings grid plus a "Market prices" side panel (below on mobile) built from `RetailPrice` chips; empty → "No recent price information". |
| `/listings/:id` | Any | `GET /listings/:id`, `GET /listings/:id/aggregation`, `GET /listings/:id/delivery-check`, `GET /users/me/addresses`, `POST /reports` | `PhotoGallery`, crop, variety, grade (labelled as the farmer's), price, minimum order, harvest date, packaging, location (no contact details), farmer public name and verified badge. Buyer action panel: address select + delivery check result (fee guide or "not delivered here yet"), aggregation progress bar when a threshold exists ("450 / 500 kg"), buttons "Chat with farmer" (FE-Step 11) and "Order" (FE-Step 12), shown disabled with "coming soon" text until those steps exist. General users see the apply hint from `allowed_actions`. "Report listing" in the overflow menu. |
| `/prices` | Any | `GET /price-gaps` | Per crop: farm-gate, Dhaka retail and HarvestX median per kg, each labelled with source and date; estimates marked. |
| `/prices/:cropId` | Any | `GET /crops/:id/price-gap` | Same for one crop, with a quantity input (`quantity_kg`) showing the server's earnings estimate and assumptions; missing inputs → "No recent data". A bar chart compares the three per-kg prices. |

Also build `PhotoGallery` and the generic `ReportDialog` (target type + id, reason; `POST /reports`) used again in
later steps.

Tests: filters write to the URL and refetch; `RetailPrice` never renders with the farmer price style; listing page
hides buyer actions from a general user.
