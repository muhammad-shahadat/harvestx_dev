# LATER.md: small gaps to review in FE-Step 29

Each later step should append its new gaps here (backend gaps, frontend leftovers, test problems).

## Backend gaps
- GET /users/me has no suspension reason (Step 5).
- Upazila endpoints return no upazila name; listing cards have no farmer verified flag (Step 7).
- Stock adjustment ignores the reason; GET /farmers/me/listings has no photo, no pending-change marker and only unit_code (Step 8).
- A draft listing cannot be created at wizard step 1; the server does not read photo EXIF (Step 9).
- PUT /photos/order works only when a draft exists (Step 10).
- GET /conversations has no last message text or listing title (Step 11).
- Farmer cannot read GET /orders/:id/aggregation; commission_rate is not shown (Step 13).

## Frontend
- Add a Prices link to the navigation (Step 7).

## Tests
- Flaky: "hides the buyer actions from a general user" in browse.test.jsx, and some auth tests.

## Manual checks
- Click the Google login button once in the browser (the tests mock it off).

## FE-Step 15 (checkout and payment pages)
- Backend gap: no `GET /payments/by-ref/:merchant_ref`; the amount and order number on the payment page come from `sessionStorage` and are left out when it is missing (already known).
- The result page links to the order only; the invoice link comes with the order's payments section in FE-Step 16 (`GET /orders/:id/invoices`).
- The "contact support" link on the late and mismatch results is left out until the `/support` pages exist (FE-Step 22); the text still says to contact support.
