# FE-Step 25: Admin catalogue, settings, prices, coverage

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 5 and 6.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/admin/crops` | Admin(master_data) | `GET /crops`, `POST /admin/crops`, `PATCH /admin/crops/:id`, `POST /admin/crops/:id/aliases`, `DELETE /admin/crops/:id/aliases/:alias_id` | Table with `include_inactive=true`; add and edit in a sheet; aliases as removable chips. |
| `/admin/units` | Admin(master_data) | `GET /units`, `POST /admin/units`, `PATCH /admin/units/:id` | Note that old orders keep their factor. |
| `/admin/locations` | Admin(master_data) | `GET /districts`, `PATCH /admin/districts/:id`, `GET /districts/:id/upazilas`, `POST /admin/upazilas`, `PATCH /admin/upazilas/:id` | District list, then its upazilas. |
| `/admin/markets` | Admin(master_data) | `GET /markets`, `POST /admin/markets`, `PATCH /admin/markets/:id` | Dhaka reference switch. |
| `/admin/settings` | Admin(settings) | `GET /admin/business-settings`, `GET /admin/business-settings/:key/versions`, `POST /admin/business-settings/:key/versions` | Each setting with its current value; "Change" asks for the new value and a reason; version history. |
| `/admin/policies` | Admin(settings) | `GET /policies`, `GET /policies/:kind/:version`, `POST /admin/policies` | Three kinds; new version form with Bengali and English text side by side and a preview. |
| `/admin/promotions` | Admin(settings) | `GET /admin/promotions`, `POST /admin/promotions`, `PATCH /admin/promotions/:id` | Table and form. |
| `/admin/price-entries` | Admin(price_entries) | `GET /admin/price-entries`, `POST /admin/price-entries`, `PATCH /admin/price-entries/:id`, `POST /admin/price-entries/:id/expire`, `GET /admin/price-entries/:id/revisions` | Retail and farm-gate entries (filter `price_type`), current or expired; edit needs a reason; revision history. |
| `/admin/coverage` | Admin(settings), read for Staff(logistics) | `GET /admin/service-areas`, `POST /admin/service-areas`, `PATCH /admin/service-areas/:id`, `GET /admin/delivery-routes`, `POST /admin/delivery-routes`, `PATCH /admin/delivery-routes/:id` | Two tabs: service areas and routes (with fee guide). |
| `/admin/aggregation` | Admin(settings) | `GET /admin/aggregation-thresholds`, `POST /admin/aggregation-thresholds`, `POST /admin/aggregation-thresholds/:id/deactivate` | Thresholds per district and crop; warns that a lower value can confirm waiting orders. |

Build one reusable "simple CRUD page" (table + sheet form) and use it for the master data pages.

Tests: setting change needs a reason; policy form needs both languages.
