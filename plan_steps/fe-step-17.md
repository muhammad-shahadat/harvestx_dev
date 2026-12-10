# FE-Step 17: Farmer pickup and delivery cards

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 5, 6 and 7.

Screens (sections of the order page):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| order page, farmer pickup card | Farmer (own) | `GET /orders/:id/pickup-preparation`, `PUT /orders/:id/pickup-preparation`, `POST /orders/:id/ready-for-pickup` | Form: pickup location, window, packaging, package count; "Ready for pickup" after saving (paid orders only). |
| order page, delivery card | Party | `GET /orders/:id/shipment`, `GET /orders/:id/pickup-record` | Shipment `Timeline`; pickup record (actual quantity, grade, shortage or excess result), read only. No partner or other-party contacts. |

Tests: ready-for-pickup is disabled until the preparation is saved and the order is paid; the delivery card shows no
contact details.
