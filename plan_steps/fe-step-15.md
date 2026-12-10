# FE-Step 15: Checkout and payment pages

Part of `FRONTEND_PLAN.md`. Rules: `frontend/CLAUDE.md`. Look: `frontend/DESIGN.md` (only the sections named below).
Exact field names and payloads: `frontend/API_NOTES.md` (facts already read from the backend), then the backend
validators and controllers for the endpoints below. The Postman collection
(`backend/postman/harvestx.postman_collection.json`) has request bodies and test scripts, not saved responses;
real response shapes come from the backend code and `API_NOTES.md`.
Build only this step. Finish with the report described in `frontend/CLAUDE.md`.

DESIGN.md sections to read: 5, 6, 7 and 9.

Screens:

| Route | Who | Endpoints | Notes |
|---|---|---|---|
| `/orders/:id/checkout` | Buyer (own) | `GET /orders/:id/checkout`, `GET /orders/:id/policies`, `POST /orders/:id/payments` | Breakdown exactly as the server sends it (product, delivery charge, platform charge, discount line only if present, total; `total_payable` is null until the delivery plan exists). `enabled: false` → list `blocked_reasons` in words and no pay button. `payment_in_progress` → "Continue payment" (the same call resumes it). Policy acknowledgement checkbox. "Pay ৳X" sends `{ snapshot_version, policy_versions: { cancellation, adjustment } }`, never an amount, and stays disabled until the response arrives (no double submit). A 200 with `resumed: true` is treated like a 201. On success save `{ merchant_ref, amount, currency, order_id, order_number }` (from `payment` and the checkout data) in `sessionStorage` under `payment:<merchant_ref>`, then go to `redirect_url`: same origin → navigate by path, otherwise `location.assign`. Errors: `PAYMENT_IN_PROGRESS`, `POLICY_VERSION_MISMATCH`, `PAYMENT_GATEWAY_UNAVAILABLE`, `PAYMENT_GATEWAY_OFF` as in the table in `frontend/CLAUDE.md`. |
| `/payments/fake/:merchantRef` | Buyer (own) | `POST /fake-gateway/sessions/:merchant_ref/complete` | Secure payment page: "HarvestX Secure Payment" header with a lock icon, method choice (mobile wallet, card) with generic icons, "Pay now" and "Cancel". Amount and order number come from the `sessionStorage` entry; when it is missing (reload in another tab, other device) the page still works and simply leaves those two lines out. Pay sends `{ outcome: 'success' }`, Cancel sends `{ outcome: 'cancelled' }` (the endpoint also accepts `failure`; the page does not send it). Buttons disabled while the request runs. Then go to `/payments/result?order=<order_id>&ref=<merchant_ref>`; with no `order_id` known, go to `/orders` with a toast "We are checking your payment, open the order to see its status". No text on the page calls it a test. |
| `/payments/result?order=&ref=` | Buyer (own) | `GET /orders/:id/payments`, `POST /payments/:id/verify` | Finds the payment attempt whose `merchant_ref` equals `ref` in the order's payments, calls verify once, then shows by result: paid (`order.payment_status === 'paid'` or outcome `applied`/`duplicate` with paid) → order confirmed, link to the order and invoice; `pending` → "Check again" button (and "Continue payment" when `redirect_url` is set); `closed` → "payment was not completed, try again" → checkout; `late` → "payment arrived late, we will review it or refund it" (support link); `ignored` → read `order.payment_status` and show the matching message; 409 `PAYMENT_MISMATCH` → "the amount did not match, we are checking" state. Removes the `sessionStorage` entry once a final result is shown. |

Add a "Pay now" action to the order panel (FE-Step 13) for the buyer while `order_status` is `awaiting_payment` and
`checkout.enabled`; it links to `/orders/:id/checkout`.

Tests: pay button disabled until the box is ticked and while the request runs; the payment request body has no amount;
same-origin `redirect_url` navigates, a different origin calls `location.assign`; the payment page works with and
without the `sessionStorage` entry; result page handles `applied`, `pending`, `closed`, `late` and the 409; unpaid
checkout with `blocked_reasons` shows no button; no placeholder or test wording on either page (string test over the
i18n texts of these pages).

Check by hand: order → accept (farmer) → delivery plan (Postman or FE-Step 28) → pay through the UI → order shows
paid.
