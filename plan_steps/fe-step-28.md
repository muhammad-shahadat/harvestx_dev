# FE-Step 28: Logistics panel

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 3, 5, 6 and 7.

Screens (in `StaffLayout`):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/logistics` | Staff(logistics) | `GET /dashboards/logistics` | Stat cards the payload supports: awaiting delivery plan, awaiting assignment, delivery exceptions, pickups (`pickups.count`, runs by status from `run_counts`), unread threshold notices; short lists. Not built: "runs today" (the counts are by status, not by date). Lists refetch every 60 s. |
| `/logistics/orders` | Staff(logistics) | `GET /logistics/orders`, `PUT /logistics/orders/:id/delivery-plan`, `GET /logistics/orders/:id/contacts`, `GET /orders/:id/pickup-preparation` | Tabs awaiting plan and awaiting assignment (`stage`); delivery plan form (charge, pickup window, delivery window; fee guide shown); contacts in a sheet (staff only). |
| `/logistics/pools` | Staff(logistics) | `GET /logistics/aggregation-pools`, `POST /logistics/aggregation-pools/:id/close` | Reached and reduced pools. |
| `/logistics/partners` | Staff(logistics) | `GET /logistics/delivery-partners`, `POST /logistics/delivery-partners`, `PATCH /logistics/delivery-partners/:id` | Table and form. |
| `/logistics/runs` | Staff(logistics) | `GET /logistics/delivery-runs`, `POST /logistics/delivery-runs` | Filters `partner_id`, `run_date`, `status`; create a run: partner, date, pick paid orders. |
| `/logistics/runs/:id` | Staff(logistics) | `GET /logistics/delivery-runs/:id`, `POST /logistics/delivery-runs/:id/shipments`, `POST /logistics/delivery-runs/:id/dispatch`, `POST /logistics/delivery-runs/:id/complete`, `POST /logistics/delivery-runs/:id/cancel` | Run with its shipments; add order; dispatch, complete, cancel (only before pickup). |
| `/logistics/shipments` | Staff(logistics) | `GET /logistics/shipments` | Filters `status`, `run_id`, `order_status`, exceptions. |
| `/logistics/shipments/:id` | Staff(logistics) | `GET /logistics/shipments/:id`, `POST /logistics/shipments/:id/pickup-record`, `POST /logistics/shipments/:id/status-updates`, `POST /logistics/shipments/:id/failed-attempts`, `POST /logistics/shipments/:id/receipt-proofs`, `POST /logistics/shipments/:id/resolve-exception` | Big buttons for field use on a phone: record pickup (actual quantity, grade, photos up to 3 or farmer acknowledgement), in transit, failed attempt (kind, reason, evidence, reschedule), proof of receipt (code entry, photo or signature), delivered (only after proof). Resolve exception (admin only): reschedule or cancel with refund. |

Tests: pickup form needs a photo or the acknowledgement; delivered is disabled until a proof exists; resolve
exception hidden from a logistics operator.
