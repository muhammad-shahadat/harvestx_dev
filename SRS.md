# HarvestX: Functional Requirements

HarvestX is a district-based farm-to-buyer agricultural marketplace and aggregation platform for Bangladesh.

## Roles

| Role | Description |
| --- | --- |
| Farmer | Verified crop producer. Lists crops, chats with buyers, accepts orders, prepares pickup, receives payouts. |
| Business Buyer | Approved wholesaler, retailer, restaurant or hotel. Browses, negotiates, orders, pays. |
| General User | Registered user without farmer or buyer approval. Can browse listings and retail prices only. |
| Logistics Operator | Staff. Manages pickup, shipment assignment, delivery status, quantity adjustments. |
| Administrator | Staff. Manages verification, moderation, prices, refunds, payouts, settings, reports. |

## Modules

1. [Authentication and Accounts](#module-1-authentication-and-accounts) (FR-1 to FR-4)
2. [Navigation and Discovery](#module-2-navigation-and-discovery) (FR-5 to FR-7)
3. [Crop Listings](#module-3-crop-listings) (FR-8 to FR-12)
4. [Communication](#module-4-communication) (FR-13 to FR-15)
5. [Aggregation / Minimum Quantity Engine](#module-5-aggregation--minimum-quantity-engine) (FR-16 to FR-18)
6. [Orders](#module-6-orders) (FR-19 to FR-22)
7. [Checkout and Payment](#module-7-checkout-and-payment) (FR-23 to FR-25)
8. [Delivery and Logistics](#module-8-delivery-and-logistics) (FR-26 to FR-30)
9. [Farmer Payout](#module-9-farmer-payout) (FR-31, FR-32)
10. [Retail Price Information](#module-10-retail-price-information) (FR-33, FR-34)
11. [Administration and Operations](#module-11-administration-and-operations) (FR-35 to FR-38)
12. [Cross-Cutting Requirements](#module-12-cross-cutting-requirements) (FR-39, FR-40)
13. [Demand and Savings Insight](#module-13-demand-and-savings-insight) (FR-41, FR-42)

---

## Module 1: Authentication and Accounts

### FR-1 Registration, login and contact details

- **FR-1a** Users shall be able to register and log in using Google Sign-In.
- **FR-1b** Users shall be able to register with an email address and password. The system shall send a verification email through an email service such as Brevo or Nodemailer, and the account shall not become active until the email is verified.
- **FR-1c** Users shall be able to log out.
- **FR-1d** Google Sign-In users shall recover account access through their Google account. Email-registered users shall recover access through a reset link sent to the registered email address.
- **FR-1e** The profile shall collect a mobile number for pickup and delivery contact purposes. The number is not OTP-verified.
- **FR-1f** A user's mobile number shall be visible only to Administrators and Logistics Operators, who may share it with the assigned delivery partner for that order. It shall not be shown to other users.
- **FR-1g** One email address shall map to one account. Registering with Google and with email for the same address shall resolve to a single account.

### FR-2 Roles, approval status and suspension

- **FR-2a** The system shall support the roles Farmer, Business Buyer, General User, Administrator and Logistics Operator.
- **FR-2b** Access to features shall depend on role and approval status, and shall be enforced on the server for every request, not only hidden in the interface.
- **FR-2c** Every self-registered user shall start as a General User and may apply to become a Farmer (FR-3) or Business Buyer (FR-4). An account shall hold one role at a time.
- **FR-2d** Administrator and Logistics Operator accounts shall be created and deactivated only by Administrators; they cannot self-register. Staff permissions (for example refunds and payouts) shall be grantable per responsibility.
- **FR-2e** Suspended accounts shall be restricted from starting new commercial activity: new listings, chats, order requests, demand requests and offers.
- **FR-2f** Suspension shall not cancel orders already in progress. Those orders shall continue through fulfilment, complaints and payout under Administrator oversight.

### FR-3 Farmer verification and profile

- **FR-3a** The system shall collect farmer details and farmer-card information (card number and card image).
- **FR-3b** Administrators shall be able to manually approve, reject (with a reason) or request corrections.
- **FR-3c** Farmers shall be able to track their verification status (Pending, Approved, Rejected, Correction Requested).
- **FR-3d** Farmers shall be able to resubmit verification after a rejection or correction request.
- **FR-3e** Verification documents shall be visible only to authorized staff.
- **FR-3f** Users shall be able to manage their profile.
- **FR-3g** Users shall be able to manage pickup or delivery addresses.
- **FR-3h** If a farmer's verification is withdrawn or the account is suspended, the farmer's live listings shall be hidden from buyers until the account is reinstated.

### FR-4 Business buyer details and approval

- **FR-4a** The system shall collect buyer business details: business name, type, contact person, mobile number and address.
- **FR-4b** Administrators shall be able to approve, reject (with a reason) or request corrections to a buyer application.
- **FR-4c** Buyers shall be able to track their approval status and resubmit after a rejection or correction request.
- **FR-4d** Until approved, a buyer shall not be able to start conversations, place orders or post demand requests.
- **FR-4e** Any buyer verification documents shall be visible only to authorized staff.

---

## Module 2: Navigation and Discovery

### FR-5 District and upazila navigation

- **FR-5a** After login, the system shall display Bangladesh's 64 districts as cards.
- **FR-5b** When a district is selected, the system shall show the upazilas of that district.
- **FR-5c** When an upazila is selected, the system shall show the crop listings located in that upazila. Only live listings shall be shown: approved, not paused or archived, and in stock.
- **FR-5d** The upazila page shall show the retail-price sidebar (FR-33).
- **FR-5e** All logged-in roles, including General Users, shall be able to browse districts, upazilas and live listings.

### FR-6 Search and filters

- **FR-6a** Users shall be able to search crops by name in Bengali or English, including partial matches, using the crop names maintained in FR-36g.
- **FR-6b** Users shall be able to filter results by district and upazila.
- **FR-6c** Search and filter results shall include listings without an asking price.
- **FR-6d** Search and filter results shall return only live listings, as in FR-5c.

### FR-7 Listing details

- **FR-7a** A listing page shall display photographs, description, farmer information, location, quantity, unit, minimum purchase quantity, packaging, availability date and asking price.
- **FR-7b** A listing without an asking price shall show "Price negotiable".
- **FR-7c** Grades shall be marked as farmer-provided.
- **FR-7d** Farmer information shall show the farmer's name, location and a "Verified" indicator. It shall not show contact details (FR-1f, FR-14).
- **FR-7e** General Users shall be able to view listing details but shall not see chat or order actions; they shall instead be told how to apply as a buyer.

---

## Module 3: Crop Listings

### FR-8 Listing management by farmers

- **FR-8a** Verified farmers shall be able to create and edit their own listings.
- **FR-8b** A farmer shall be able to publish a listing. Publishing submits it for administrator approval (FR-12); the listing goes live only after approval.
- **FR-8c** Farmers shall be able to pause and resume their own listings. A paused listing is hidden from buyers, and open orders are unaffected.
- **FR-8d** Farmers shall be able to archive their own listings. An archived listing is hidden from buyers, and open orders are unaffected.
- **FR-8e** Farmers shall not be able to modify, pause or archive another farmer's listings; this shall be enforced on the server.

### FR-9 Listing content

Each listing shall contain:

- **FR-9a** Crop name (selected from the maintained crop list, FR-36g), variety and description.
- **FR-9b** Photographs (FR-10).
- **FR-9c** Location: district, upazila and pickup area.
- **FR-9d** Available quantity, unit and minimum purchase quantity.
- **FR-9e** Availability or harvest date.
- **FR-9f** An optional farmer-declared quality grade (A, B or C), shown as farmer-provided.
- **FR-9g** An optional asking price in BDT per unit.
- **FR-9h** Packaging units, such as sack or crate, shall include a stated weight.
- **FR-9i** Stock status shall be kept up to date. Available quantity shall reduce automatically when stock is reserved (FR-20e) and be restored when a reservation is released; the listing shall show Out of Stock at zero. Farmers may also adjust stock manually.

### FR-10 Image upload

- **FR-10a** The system shall validate image file types and size limits (limits configurable).
- **FR-10b** The system shall compress images before upload to suit slow connections.
- **FR-10c** The system shall support camera capture and record GPS and timestamp metadata with the image.
- **FR-10d** The system shall show upload failures and allow retries.
- **FR-10e** A failed or retried upload shall not lose the listing draft.
- **FR-10f** A listing shall require at least one photograph to be submitted; the maximum number of photographs is configurable.
- **FR-10g** If camera or GPS access is unavailable, the farmer may upload from the gallery. Administrators shall see that no GPS metadata was captured.

### FR-11 AI image check

- **FR-11a** The system shall use AI to compare each uploaded image with the entered crop name and return one result: match, mismatch, uncertain or failed.
- **FR-11b** The result shall be stored with the image and shown to the reviewing Administrator.
- **FR-11c** For a mismatch, uncertain or failed result, the farmer shall be able to correct the image or crop name, or send the image for administrator review.
- **FR-11d** Flagged images shall appear in the administrator's flagged-image queue (FR-36b).
- **FR-11e** The result shall not be presented as proof of ownership, quantity or quality, and shall be labelled as an automated check.
- **FR-11f** A failed or unavailable AI check shall not block submission; the listing shall go to review marked "check failed".

### FR-12 Listing approval

- **FR-12a** New listings shall require administrator approval before becoming live.
- **FR-12b** Edits to crop, variety, description, photographs or location shall require re-approval, and the previously approved version shall stay live until the change is approved. Edits to quantity, minimum purchase quantity, availability date, asking price or stock status shall apply immediately.
- **FR-12c** Administrators shall be able to approve, reject with a reason, or request changes. The farmer shall be notified (FR-37).
- **FR-12d** Only approved listings shall be visible to buyers.

---

## Module 4: Communication

### FR-13 Private chat

- **FR-13a** Approved buyers shall be able to start a private real-time chat with a farmer from a listing or from a demand-request offer (FR-41).
- **FR-13b** Farmers shall be able to reply in chats that buyers have started. Farmers shall not start chats.
- **FR-13c** General Users shall not be able to start trade chats.
- **FR-13d** Messages shall reach online participants in real time and appear when an offline participant next opens the app.
- **FR-13e** Message history with timestamps shall be retained and visible to the participants.
- **FR-13f** Administrators shall be able to read a conversation only when it is linked to a report, complaint or dispute. Each such access shall be recorded in the audit history (FR-36h).
- **FR-13g** A buyer shall be able to start an order request from a conversation, with the listing and agreed terms prefilled (FR-19).

### FR-14 Masking of phone numbers and links

- **FR-14a** The system shall automatically detect and mask phone numbers in chat messages, including numbers written in Bengali digits or split by spaces or symbols.
- **FR-14b** The system shall automatically detect and mask external links and email addresses in chat messages.
- **FR-14c** The same masking shall apply to listing descriptions, demand-request and offer text (FR-41) and order notes.
- **FR-14d** Masking shall be applied before the text is stored or delivered, and the sender shall be told that content was masked.
- **FR-14e** Repeated masking events by one user shall be recorded and visible to Administrators in the reports queue (FR-36c).
- **FR-14f** Structured delivery, pickup and complaint fields (FR-3g, FR-27, FR-30) are not masked, because only the parties and staff involved can see them.

### FR-15 Reporting and blocking

- **FR-15a** Users shall be able to report a misleading listing, an abusive message or a suspicious account, giving a reason and an optional note.
- **FR-15b** Reports shall enter the administrator queue (FR-36c) with a tracked status, and the reporter shall be notified of the outcome (FR-37).
- **FR-15c** Users shall be able to block another user from sending them unsolicited communication, and to unblock them. A blocked user shall not be able to start or continue a chat with the blocker.
- **FR-15d** Blocking shall not remove or hide order, complaint or payment records. System notifications about orders the two users share shall continue, and blocking shall not cancel orders in progress.

---

## Module 5: Aggregation / Minimum Quantity Engine

In this module, "district" means the district of the listing's pickup location, because the threshold exists to fill a collection run in that district.

### FR-16 Thresholds

- **FR-16a** Administrators shall be able to set a minimum quantity threshold per district and per crop.
- **FR-16b** Quantities in other units shall be converted to kg using the unit table (FR-36g) before they are totalled or compared.
- **FR-16c** Administrators shall be able to change or remove a threshold. A change applies to orders not yet confirmed and shall be recorded in the audit history.
- **FR-16d** Where no threshold is set for a district and crop, orders shall not wait for aggregation.

### FR-17 Totals and automatic confirmation

- **FR-17a** The system shall total order quantities per district and crop. An order counts toward the total once the farmer has accepted it and the buyer has confirmed any proposed changes (FR-20).
- **FR-17b** When the total reaches the threshold, the system shall automatically confirm all counted orders. Confirmed orders move to Awaiting Payment and their payment period starts.
- **FR-17c** When the threshold is reached, the system shall notify operations staff (FR-37).
- **FR-17d** Totalling and confirmation shall be atomic: each order is confirmed exactly once, even when several orders arrive at the same moment.
- **FR-17e** An order accepted after the threshold has already been reached shall be confirmed immediately.
- **FR-17f** If a confirmed order is later cancelled or expires unpaid, the other confirmed orders stay confirmed. Operations staff shall be notified of the reduced total and decide whether to proceed.

### FR-18 Progress and shortfall

- **FR-18a** The system shall show aggregation progress (for example 450 / 500 kg) to buyers on the listing page for that district and crop, and on their own order. Only totals shall be shown, never other buyers' details.
- **FR-18b** If the aggregation deadline (FR-38a) passes before the threshold is reached, each affected buyer shall be offered the option to wait or cancel.
- **FR-18c** A buyer who chooses to wait stays counted for a further configurable waiting period. A buyer who cancels is released with no charge, because no payment has been taken, and the reserved stock is released.

---

## Module 6: Orders

### FR-19 Order request

- **FR-19a** Only approved buyers shall be able to create order requests.
- **FR-19b** An order request shall be for one listing from one farmer. It may be started from the listing, from a chat (FR-13g) or from a demand-request offer (FR-41e). An offer with no linked listing cannot be ordered until the farmer links one of their approved listings.
- **FR-19c** The request shall contain quantity, unit, proposed price, delivery address and requested delivery date, using the terms agreed in chat where there was a chat.
- **FR-19d** Where the listing has an asking price it shall be the default proposed price; otherwise the buyer proposes one.
- **FR-19e** A final price shall be agreed before payment is enabled. The final price is the price the farmer accepts, or the changed price the buyer confirms under FR-20d.

### FR-20 Validation, acceptance and reservation

- **FR-20a** On creation the system shall validate stock, minimum purchase quantity, unit and required data.
- **FR-20b** The farmer shall be able to accept, reject or propose changes (quantity, price or date) within the acceptance period (FR-38a).
- **FR-20c** If the farmer does not respond within the acceptance period, the order shall expire and the buyer shall be notified.
- **FR-20d** When the farmer proposes changes, the buyer shall confirm or decline within the change-confirmation period (FR-38a). A decline or no response ends the order.
- **FR-20e** When an order is accepted, and any changes are confirmed, the accepted quantity shall be reserved. For an order subject to aggregation, the reservation lasts until the aggregation deadline or the end of the buyer's chosen wait (FR-18c); after confirmation (FR-17b) it lasts for the payment period.
- **FR-20f** Reservation shall prevent overlapping allocation. It shall be atomic, so reserved quantity never exceeds available stock, and when two orders compete the one accepted first wins.
- **FR-20g** Reserved quantity shall be released when the reservation expires or the order is cancelled, rejected or unpaid at the end of the payment period.

### FR-21 Order snapshot and status tracking

- **FR-21a** The system shall preserve a snapshot of product information, prices, quantities, charges and terms for each order. The snapshot changes only when agreed order changes are confirmed; later listing edits shall not affect existing orders.
- **FR-21b** Order, payment, delivery, refund and payout statuses shall be tracked separately.
- **FR-21c** Each status change shall be saved in a timestamped history that records who or what made the change and, where given, the reason.
- **FR-21d** Status history shall be append-only.

### FR-22 Cancellation and rescheduling

- **FR-22a** The cancellation policy, by order stage, shall be shown to the farmer before accepting an order and to the buyer before payment.
- **FR-22b** Before payment, the buyer or the farmer shall be able to cancel an order directly, which releases the reservation. After payment, either party shall be able to request cancellation with a reason, handled according to order stage and policy.
- **FR-22c** Administrators shall decide cancellation requests made after payment and shall coordinate the refund (FR-25), stock adjustment and delivery cancellation.
- **FR-22d** A failed pickup shall be documented (reason, evidence where available, who was notified) and rescheduled with a new date and time.
- **FR-22e** A failed delivery attempt shall be documented in the same way and rescheduled. After a configurable number of failed attempts the shipment shall move to Delivery Exception for Administrator decision (FR-29).
- **FR-22f** All affected parties shall be notified of cancellations and rescheduling (FR-37).

---

## Module 7: Checkout and Payment

### FR-23 Checkout

- **FR-23a** Payment shall be enabled only when all of the following are true: the farmer has accepted the order and the buyer has confirmed any changes; the final price is agreed (FR-19e); the delivery charge and schedule are confirmed (FR-26c); the aggregation threshold is reached or does not apply (FR-17b); and the payment period has not expired.
- **FR-23b** Before payment, the system shall show the subtotal, confirmed delivery charge, platform charges, discounts and final payable amount in BDT.
- **FR-23c** Discounts shall appear only where an Administrator-configured promotion applies; otherwise no discount line is shown.
- **FR-23d** The buyer shall confirm the amount and terms, including the cancellation and quantity-adjustment policies, before paying.
- **FR-23e** The buyer shall pay through one integrated payment gateway.
- **FR-23f** Payment shall be completed before dispatch; an unpaid order cannot be assigned for pickup (FR-27a).
- **FR-23g** If the payment period ends unpaid, the order shall expire and the reservation shall be released (FR-20g).

### FR-24 Payment confirmation and records

- **FR-24a** Confirm payments using verified provider responses with matching order reference, amount and currency.
- **FR-24b** Prevent duplicate payment updates, so each provider transaction is applied once.
- **FR-24c** Check pending transactions before allowing a retry.
- **FR-24d** Reconcile late payments against stock. If a payment arrives after the payment period and the stock is still available, the order shall be reinstated; otherwise it shall be flagged for an Administrator to refund or reinstate.
- **FR-24e** Provide downloadable invoices and receipts, in BDT, for paid orders.
- **FR-24f** A failed or cancelled payment shall leave the order Awaiting Payment until the payment period ends, and the buyer may retry.

### FR-25 Refunds

- **FR-25a** Authorized Administrators shall be able to issue full or partial refunds against the original payment.
- **FR-25b** Each refund shall record the amount, reason, reference and outcome.
- **FR-25c** Total refunds against a payment shall not exceed the amount paid.
- **FR-25d** Refund status (Requested, Approved, Processed, Failed) shall be tracked and the buyer notified (FR-37).
- **FR-25e** A refund that relates to product value shall reduce the farmer's net payable (FR-31d).

---

## Module 8: Delivery and Logistics

### FR-26 Delivery locations, charge and schedule

- **FR-26a** The system shall maintain supported pickup and delivery locations by district and upazila.
- **FR-26b** Unsupported routes shall be identified before order confirmation. The buyer shall be told when creating the order request (FR-19), and an order on an unsupported route shall not proceed.
- **FR-26c** An Administrator or Logistics Operator shall provide the delivery charge and delivery schedule for each order before payment. Until they are set, payment is not enabled (FR-23a).
- **FR-26d** The confirmed charge and schedule shall be shown to the buyer, and the pickup schedule to the farmer.

### FR-27 Assignment and pickup preparation

- **FR-27a** Logistics Operators shall assign paid orders, one or more per run, to a delivery partner or transporter. Unpaid orders cannot be assigned.
- **FR-27b** Delivery partners and transporters are not system users in this version. Operators shall maintain their records (name, contact, vehicle) and update shipment status on their behalf.
- **FR-27c** Farmers shall provide the pickup location and pickup window.
- **FR-27d** Farmers shall provide packaging details and package count.
- **FR-27e** Farmers shall mark an order Ready for Pickup.
- **FR-27f** The farmer and buyer shall be notified when a delivery partner is assigned (FR-37).

### FR-28 Pickup record and quantity adjustments

- **FR-28a** At pickup, the operator shall record the time, package count, and actual weight or quantity.
- **FR-28b** The operator shall record a quality grade of A, B or C. This is separate from the farmer-declared grade (FR-9f).
- **FR-28c** The operator shall record handover evidence, such as a photograph and the farmer's acknowledgement.
- **FR-28d** Quantity differences shall follow the disclosed adjustment policy, including a configurable tolerance (FR-38a).
- **FR-28e** If the actual quantity exceeds the ordered quantity, extra charges shall need the buyer's approval. Without approval, only the ordered quantity ships.
- **FR-28f** If the actual quantity is short, the price shall be adjusted or the buyer refunded for the shortage (FR-25), and the farmer's payout adjusted (FR-31d).
- **FR-28g** The adjustment policy shall be disclosed to farmers before they accept an order and to buyers before payment (FR-23d).

### FR-29 Shipment status and proof of receipt

- **FR-29a** Operators shall update shipment status using: Scheduled, Picked Up, In Transit, Delivery Attempted, Delivered, Delivery Exception.
- **FR-29b** Each status update shall be time-stamped and record the operator. Delivery Attempted and Delivery Exception shall require a reason.
- **FR-29c** Buyers and farmers shall view the shipment timeline for their own order. Neither shall see the other's contact details.
- **FR-29d** Receipt shall be supported by recipient confirmation or other approved proof, such as a confirmation code shown in the buyer's account, a signature or a photograph, recorded by the operator.
- **FR-29e** A shipment can be marked Delivered only when proof of receipt is recorded.

### FR-30 Inspection, acceptance and complaints

- **FR-30a** The inspection period shall start when the shipment is marked Delivered; its length is configurable (FR-38a).
- **FR-30b** Within the inspection period, buyers shall be able to accept the delivery.
- **FR-30c** Within the inspection period, buyers shall be able to report missing quantity, wrong crop, damage, spoilage or specification mismatch, with a description, the affected quantity and evidence such as photographs.
- **FR-30d** If the buyer neither accepts nor reports a problem before the period ends, the delivery shall be treated as accepted automatically.
- **FR-30e** The farmer shall be able to respond to a complaint with comments and evidence.
- **FR-30f** An Administrator shall resolve the complaint with a recorded outcome (reject, adjustment, partial refund or full refund) and reason. Complaint details, evidence, responses and the resolution shall be retained.
- **FR-30g** Receipt (Delivered) and acceptance shall be recorded separately, each with its own timestamp.
- **FR-30h** An open complaint shall hold the related payout until it is resolved (FR-31g).

---

## Module 9: Farmer Payout

### FR-31 Payout details and net payable

- **FR-31a** The system shall collect payout details from farmers (a mobile financial service account or a bank account).
- **FR-31b** Administrators shall verify payout details before the first payout and after any change. Unverified details cannot receive a payout.
- **FR-31c** Payout details shall be visible only to the farmer and authorized staff, with account numbers partly masked.
- **FR-31d** The system shall calculate net payable as: product value (accepted or actual quantity times agreed price), minus commission, minus refunds and adjustments. The commission rate is configurable (FR-38a).
- **FR-31e** The buyer shall bear all transport costs through the delivery charge (FR-23b). No transport cost shall be deducted from the farmer's payout, and the settlement policy shown to farmers before they accept an order shall say so.
- **FR-31f** The disclosed settlement and dispute policy (payout timing, deductions, how disputes affect payout) shall be shown to farmers before they accept their first order, and the system shall follow it.
- **FR-31g** A payout becomes eligible when delivery is accepted, explicitly or automatically (FR-30d), and no complaint is open on the order.
- **FR-31h** A settlement statement shall be saved for each order, with the rates and amounts used at that time.

### FR-32 Payout recording and visibility

- **FR-32a** Authorized staff (Administrators or staff they authorize) shall record each payout through the approved channel, with amount, reference and date.
- **FR-32b** Payout status shall be tracked as Pending, Processing, Paid, Failed or Reversed. A payout held for an open complaint stays Pending.
- **FR-32c** A failed or reversed payout shall be corrected or re-initiated with a reason, and every attempt shall be kept.
- **FR-32d** Total paid for an order shall not exceed its net payable amount.
- **FR-32e** Farmers shall be able to view the settlement breakdown for each order and their payout history.
- **FR-32f** The farmer shall be notified when a payout status changes (FR-37).

---

## Module 10: Retail Price Information

### FR-33 Retail price sidebar

- **FR-33a** The upazila page sidebar shall display recent retail prices with crop, market, price, unit, observation date and source.
- **FR-33b** The sidebar shall show current retail-type entries (FR-34a) for the crops listed in that upazila, from markets in the same district and from the Dhaka reference markets.
- **FR-33c** Retail prices shall be clearly labelled and styled so they cannot be mistaken for farmers' asking prices.
- **FR-33d** When no current entry exists, the sidebar shall show "No recent price information" (FR-34e).

### FR-34 Price entry management

- **FR-34a** Administrators shall be able to add a price entry with price type (retail market price or farm-gate price), crop, market or location, price, unit, observation date and source.
- **FR-34b** Administrators shall be able to correct an entry; the earlier values shall be kept in history.
- **FR-34c** Administrators shall be able to expire an entry manually.
- **FR-34d** Old observations shall not appear as current: an entry older than the configurable freshness window (FR-38a) shall be treated as expired automatically.
- **FR-34e** When no current data exists, the system shall show "No recent price information".
- **FR-34f** The same entries shall supply the prices used in FR-42.

---

## Module 11: Administration and Operations

### FR-35 Role dashboards

- **FR-35a** The Farmer dashboard shall show listings, inquiries, orders, payouts, and demand requests with the farmer's offers.
- **FR-35b** The Buyer dashboard shall show conversations, orders, payments, deliveries, and demand requests with the offers received.
- **FR-35c** The Administrator dashboard shall show records for their responsibilities: pending approvals, flagged images, reports, open complaints, refunds, payouts, payment discrepancies and aggregation progress.
- **FR-35d** The Logistics Operator dashboard shall show records for their responsibilities: orders awaiting delivery charge and schedule, paid orders awaiting assignment, pickups, shipments, delivery exceptions and threshold-reached notices.
- **FR-35e** The General User view shall show profile details and the status of any farmer or buyer application.

### FR-36 Administration and audit history

- **FR-36a** Administrators shall manage account approvals for farmers and buyers (FR-3b, FR-4b).
- **FR-36b** Administrators shall review flagged images (FR-11d) and approve them, require a replacement, or reject the listing.
- **FR-36c** Administrators shall handle reports (FR-15): review, take action and record the outcome.
- **FR-36d** Administrators shall manage listings: approve, reject, hide or remove (FR-12).
- **FR-36e** Administrators shall be able to suspend or ban users, with a reason. Both block new commercial activity and hide the user's live listings; a ban also prevents login. Orders already in progress continue under Administrator oversight, and an Administrator may cancel them with refunds (FR-22c, FR-25).
- **FR-36f** Administrators shall create and deactivate staff accounts and assign staff permissions (FR-2d).
- **FR-36g** Administrators shall maintain essential crop and location data: crops with Bengali and English names and common alternative names, units with their kg equivalents, districts, upazilas and markets.
- **FR-36h** Significant administrative and financial actions shall be recorded in an audit history with user, time and reason, and previous and new values where relevant. This covers approvals and rejections, suspensions, thresholds, price entries, setting changes, refunds, payouts, complaint resolutions and chat access. Audit entries cannot be edited or deleted and are visible only to authorized Administrators.

### FR-37 Notifications and support requests

- **FR-37a** The system shall provide in-app notifications for verification results, messages, listing review results, order acceptance, rejection and expiry, threshold reached, aggregation deadline, payment, delivery, complaints, refunds, payouts, demand offers and report outcomes.
- **FR-37b** Notifications shall show read or unread state and link to the related record.
- **FR-37c** Users shall be able to submit support requests linked to their account or to a specific order.
- **FR-37d** Support requests shall have a tracked status and staff replies shall be visible to the requester.

### FR-38 Business settings, reconciliation and reports

- **FR-38a** Authorized staff shall maintain business settings: delivery coverage (FR-26a), delivery fees, platform charges, commission rate, promotions (FR-23c), order acceptance period, change-confirmation period, payment period, aggregation deadline and waiting period, inspection period, quantity tolerance and adjustment policy, cancellation policy, maximum failed delivery attempts, and the retail-price freshness window.
- **FR-38b** A setting change shall apply to new orders only, because existing orders keep their snapshot (FR-21a), and shall be recorded in the audit history.
- **FR-38c** Authorized staff shall be able to review discrepancies between system records and payment-provider records for payments, refunds and payouts, and record how each was resolved.
- **FR-38d** The system shall provide basic order and financial reports (orders, payments, refunds, payouts, and orders by district and crop) with date filters and CSV export.

---

## Module 12: Cross-Cutting Requirements

### FR-39 Localisation and responsive design

- **FR-39a** The system shall provide a Bengali interface, with an English language option.
- **FR-39b** The system shall show all money in BDT (৳) with consistent formatting.
- **FR-39c** The system shall show explicit units wherever a quantity or price appears, for example BDT per kg.
- **FR-39d** The system shall show all dates and times in Bangladesh time (Asia/Dhaka, UTC+6).
- **FR-39e** The system shall use a mobile-first responsive design.
- **FR-39f** Pages shall remain usable on slow connections, using paginated lists and compressed images (FR-10b).

### FR-40 Security and data protection

- **FR-40a** The system shall encrypt sensitive data in transit (HTTPS) and at rest, including verification documents, payout details and credentials.
- **FR-40b** The system shall validate all inputs on the server.
- **FR-40c** The system shall apply rate limiting to login, chat, uploads and other abuse-prone actions.
- **FR-40d** The system shall store images in cloud storage. Verification documents shall be private and reachable only by authorized staff.
- **FR-40e** The system shall perform regular backups with a defined retention period, and restores shall be tested periodically.
- **FR-40f** The system shall not store card or wallet credentials; these are handled by the payment gateway.
- **FR-40g** Orders, chats, payment records and payout records shall be accessible only to their participants and authorized staff.

---

## Module 13: Demand and Savings Insight

### FR-41 Buyer Demand Board

- **FR-41a** Approved buyers shall be able to post a demand request with crop, quantity, unit, delivery district and upazila, required-by date, optional maximum price per unit in BDT, and notes, for example "need 500 kg tomato in Dhaka by date X".
- **FR-41b** Verified farmers shall be able to view open demand requests and filter them by district and crop. They shall see the buyer's business name and type but no contact details.
- **FR-41c** A verified farmer shall be able to respond with an offer: quantity, price per unit, available date, and an optional link to one of their own listings. A farmer has one active offer per request and may edit or withdraw it until the buyer starts a chat or order from it.
- **FR-41d** A buyer shall see all offers on their own request.
- **FR-41e** From an offer, the buyer may start a chat (FR-13) or create an order (FR-19). A buyer may order from several offers, each as a separate order. An order needs a linked approved listing; if the offer has none, the farmer must link one first.
- **FR-41f** Offers shall be visible only to the posting buyer and the offering farmer.
- **FR-41g** A demand request shall expire on its required-by date or when the buyer closes it. An expired or closed request accepts no new offers, and existing chats and orders are unaffected.
- **FR-41h** Phone numbers and external links in demand and offer text shall be masked (FR-14c).
- **FR-41i** Demand requests and offers shall be reportable (FR-15) and removable by Administrators.

### FR-42 Price Gap and Savings View

- **FR-42a** For each crop, the system shall show the farm-gate price, the Dhaka retail price and the HarvestX price side by side, in BDT per kg.
- **FR-42b** The HarvestX price shall be the median asking price of the crop's live priced listings, converted to BDT per kg and labelled as listed asking prices. If there are fewer than a configurable minimum number of such listings, it shall show "No recent data".
- **FR-42c** For a sample quantity, the system shall show how much a farmer earns in the traditional chain and on HarvestX. The sample quantity has an Administrator-set default that the viewer may change. Estimated earnings are: traditional = farm-gate price × quantity, less weight deduction, commission and transport; HarvestX = HarvestX price × quantity, less commission only, because the buyer pays transport.
- **FR-42d** The assumptions used (weight deduction, traditional-chain commission and transport, and the HarvestX commission) shall be visible to viewers and editable by Administrators. The HarvestX commission shall default to the configured commission rate (FR-38a), so the view matches real settlements.
- **FR-42e** Farm-gate and retail prices shall be entered by Administrators using the mechanism of FR-34, with the matching price type.
- **FR-42f** Every figure shall show its source and date and be labelled as an estimate.
- **FR-42g** A figure whose data is missing or expired shall be replaced by a "No recent data" message. The earnings comparison shall not be calculated when any of its inputs is missing.
- **FR-42h** The view is informational and shall not recommend prices.
- **FR-42i** The view shall be available to all logged-in users.
