# FE-Step 14: Orders: change proposals and shortfall

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 5, 6 and 7.

Screens (all sections and actions of the order page `/orders/:id`):

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| order page, change proposal card | Party | (`pending_change` from `GET /orders/:id`) | Shown when `pending_change` is present: old and new quantity, price, date, with the confirm deadline. |
| action: propose changes | Farmer (own) | `POST /orders/:id/propose-changes` | Quantity, price or date (at least one); policy acknowledgement as on accept. |
| action: buyer confirm or decline changes | Buyer (own) | `POST /orders/:id/confirm-changes`, `POST /orders/:id/decline-changes` | Shows old and new values side by side; decline ends the order (confirm dialog). |
| action: shortfall choice | Buyer (own) | `POST /orders/:id/shortfall-choice` | Shown only when `GET /orders/:id/aggregation` says `shortfall.can_choose`: wait or cancel, no charge either way; shows `shortfall.answer_by`. |

Tests: propose form needs at least one field and the policy tick; confirm and decline show only to the buyer while
`pending_change` exists; the shortfall panel appears only when `can_choose` is true.
