# HarvestX: things to do later

Last updated after Step 16. Tick items off as they are done.

## Before any real user touches the site

- [ ] Reset the Neon database password (it was leaked earlier). Update `DATABASE_URL` in `backend/.env` and on Render.
- [ ] Rotate secrets if `.env` was ever sent as context to an AI chat: `JWT_ACCESS_SECRET`, `FIELD_ENCRYPTION_KEY`, Cloudinary URL, SMTP password.
- [ ] Put a real `GOOGLE_CLIENT_ID` in `.env` (sign-in with Google is tested only with a stub).
- [ ] Send one real email through Brevo (registration or password reset) and check it arrives.
- [ ] Create a non-owner database login (`harvestx_app`) and use it instead of the owner login.
- [ ] Set up database backups (decision 18).
- [ ] Clean the old `test_` rows that earlier test runs left on Neon (new runs no longer add any).
- [ ] Check `backend/.env.example` has an empty `FIELD_ENCRYPTION_KEY=` and no real value, before any push to a public repo.

## Payments

- [ ] Now: the fake gateway is for demos only. On a deployed server it runs only with `PAYMENT_GATEWAY=fake` and `ALLOW_FAKE_PAYMENTS=true`.
- [ ] Real clients: connect a real gateway (SSLCommerz, bKash or Nagad; usually needs a trade licence and a merchant account), turn `ALLOW_FAKE_PAYMENTS` off, and remove the fake-gateway endpoint.
- [ ] Anyone who gets the demo link is "paid" without paying. Do not give it to real customers as a live shop.

## Policy texts (needed before real orders)

- [ ] Publish all three policies with `POST /admin/policies`, in Bengali and English: cancellation, adjustment, settlement. Take amounts from the seed settings. Ask Claude to draft them.
- [ ] Without them every `POST /orders` answers 409 `POLICIES_NOT_PUBLISHED`.

## Known gaps in the code

- [ ] `orders.test.js`: the test "refuses an order until every policy exists" always skips on the shared database. Rewrite it to test the check directly.
- [ ] Reinstating a late-paid order adds it back to the district pool but does not re-check whether the threshold is now reached (Step 16, default 6).
- [ ] A late delivery plan does not extend the payment period, so an order can expire before operations price it. Decide on an alert or a rule for operations.
- [ ] A suspended buyer can still pay for an existing order (the plan allows it). Confirm this is wanted.
- [ ] A stranger's `mobile_number` or `full_name` can survive when the real owner verifies an email through the link or a password reset. Close this gap.
- [ ] Step 19: test reading a chat transcript through a complaint.
- [ ] Frontend note: `listing.photo_rejected` must not be treated as "the whole listing is rejected".

## Working rules (do not forget)

- One build step per new chat. Opus 5.5 high for money steps (16, 17) and big steps.
- Commit after every step, check `git status --short` first, and make sure `.env` is never in the list.
- Re-import the Postman collection (Replace) after each step.
- Tests run on the local database `harvestx_test` (`TEST_DATABASE_URL`). If it ever needs rebuilding, run in order: `schema.sql`, `schema_extras.sql`, `seed.sql`, `seed_upazilas.sql`.
- Never put `.env`, Neon strings, passwords or keys into a chat or a prompt.

## After Step 23: one full manual test in Postman

- [ ] Give Claude two files: `API_PLAN.md` and `backend/postman/harvestx.postman_collection.json`.
- [ ] Ask for one ordered test list: what to send, in which order, and what response to expect.
- [ ] Publish the three policies first, then set delivery coverage, then follow the order flow.

ক্রেতা বাড়তি পরিমাণের সিদ্ধান্ত না নিলে shipment pickup-এ আটকে থাকবে, তা বাতিলের কোনো job নেই। পরে একটা ছোট job লাগবে।
Step 20 (payout) বানানোর সময় settlement-এ price_adjustment আর ঘাটতির refund হিসাবে ধরতে হবে। Claude Code নিজেই এটা লিখে দিয়েছে। Step 20-এর prompt-এ আমি মনে করিয়ে দেব।

মনে রাখার মতো একটা ছোট ঝুঁকি: নিয়ম ৪। gateway-তে refund ব্যর্থ হলে hold উঠে যায় আর কিছু কাটা হয় না। ক্রেতা তবু টাকা পাওনা থাকলে admin-কে হাতে নতুন refund বানাতে হবে। কাজ চলবে, কিন্তু admin ভুলে গেলে কৃষক পুরো টাকা পেয়ে যাবে। LATER.md-তে একটা লাইন লিখে রাখুন।

"Payout processing-এ থাকা অবস্থায় refund প্রসেস হলে settlement.recovery_needed খবর আসে, admin-কে হাতে আদায় করতে হবে।"

রিপোর্টের বাকিটা নিয়ে: ভুল নেই। তিনটা ছোট সীমা জানিয়েছে, কোনোটা জরুরি নয়:

একক রূপান্তরে সামান্য পূর্ণসংখ্যার পার্থক্য আসে (৮০০০ টাকা হয়ে প্রায় ৮০০০.৪৪)। গ্রহণযোগ্য।
ব্লক করা কৃষক আগের offer-এর লেখা বদলাতে পারে। LATER.md-তে লিখে রাখুন।
locked offer-এর listing পরে archive হলে নতুন listing জোড়া যায় না। এটাও LATER.md-তে।


LATER.md-তে এই লাইনগুলো যোগ করুন (আপনার সংস্করণে, ওভাররাইট করবেন না):

Step 18B: ক্রেতা বাড়তি পরিমাণের সিদ্ধান্ত না নিলে shipment pickup-এ আটকে থাকে। বাতিলের job লাগবে।
Step 19: gateway-তে refund ব্যর্থ হলে hold উঠে যায়। admin-কে হাতে নতুন refund বানাতে হবে।
Step 20: payout চলাকালীন refund হলে settlement.recovery_needed, হাতে আদায়।
Step 21: ব্লক করা কৃষক আগের offer-এর লেখা বদলাতে পারে। locked offer-এর listing archive হলে নতুন listing জোড়া যায় না।
Step 23: support লেখা mask হয় না। export-এ audit নেই।
orders test (policy না থাকলে 409) সবসময় skip হয়, ঠিক করতে হবে।