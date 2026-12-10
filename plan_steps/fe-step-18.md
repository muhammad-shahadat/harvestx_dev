# FE-Step 18: Receipt, acceptance, quantity adjustment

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
| order page, excess decision | Buyer (own) | `POST /quantity-adjustments/:id/approve`, `POST /quantity-adjustments/:id/decline` | Shows ordered vs collected and the extra amount from the server (`quantity_adjustment` from `GET /orders/:id/pickup-record`); approve → checkout for the difference (the FE-Step 15 flow); decline → only the ordered quantity ships. |
| order page, receipt code | Buyer (own) | `POST /orders/:id/receipt-code` | "Show code to the delivery person": big digits, shown once; warning that a new code replaces the old one. |
| order page, accept delivery | Buyer (own) | `POST /orders/:id/accept-delivery` | Countdown to `inspection_ends_at`; two buttons: "Accept delivery" (confirm dialog) and "Report a problem" (opens the complaint form of FE-Step 19; shown disabled until that step exists). |

Tests: receipt code shown once and cleared on leaving; accept delivery asks for confirmation; the excess decision
shows only while `buyer_decision` is pending.
