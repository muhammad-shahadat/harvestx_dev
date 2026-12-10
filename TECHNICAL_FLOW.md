# HarvestX Technical Flow

This file explains how HarvestX works, module by module, and where data is stored. Use it with `README.md` (the final FR list) to design the database schema, then the API, then the code.

**Reading order for the build:** this file → `SCHEMA_PLAN.md` (to be written) → PostgreSQL migrations → `API_PLAN.md` → backend → frontend.

HarvestX is a district-based farm-to-buyer marketplace and aggregation platform for Bangladesh. There are **13 modules**. Modules 1 to 11 and 13 have their own flows. Module 12 is cross-cutting and applies to all of them.

## 1. Roles

| Role | What they do |
|---|---|
| General User | Browses, registers, applies to become a Farmer or Business Buyer |
| Farmer | Lists crops, answers orders, prepares pickup, receives payout, sends offers |
| Business Buyer | Orders crops, pays, accepts delivery or complains, posts demand |
| Logistics Operator | Sets delivery charge and schedule, assigns delivery partners, records pickup, updates shipment status |
| Administrator | Approves users and listings, sets thresholds and settings, records refunds and payouts, resolves complaints |

Delivery partners and transporters are **not system users**. Operators record their details and update shipment status on their behalf.

External systems: Google Sign-In, Email Service (Brevo / Nodemailer), Payment Gateway, AI Image Check Service.

## 2. Data stores (these become the database tables)

Each store below is a group of related tables. The last two columns show which modules write to it and read from it.

| ID | Store | What it holds | Written by module | Read by module |
|---|---|---|---|---|
| D1 | Users & Accounts | Accounts (one per email), roles, approval and suspension status, profile, mobile number, addresses, staff accounts, farmer name, location and verified flag. | 1 | 1, 2, 4, 6, 13 |
| D2 | Verification Records | Farmer and business applications, uploaded documents (private), admin decision and reason. | 1 | 1 |
| D3 | Crop & Location Master Data | Crops (Bengali and English names, alternative names), units and the unit-to-kg table, 64 districts, upazilas, markets. | 11 | 2, 3, 5, 10 |
| D4 | Listings | Crop listings: crop, quantity, unit, price (or 'Price negotiable'), grade, location, status, AI check result and flag, available quantity. | 1, 3, 6 | 2, 3, 4, 6, 7, 10, 11, 13 |
| D5 | Image Storage (Cloud) | Listing photos in cloud storage, with GPS and time. Compressed images. | 3 | 2, 3 |
| D6 | Conversations & Messages | Private conversations (linked to a listing or an offer) and their masked messages with timestamps. | 4 | 4 |
| D7 | Reports & Blocks | User reports, block list, masking events, report outcomes. | 4 | 4 |
| D8 | Thresholds & Aggregation Totals | Admin-set minimum kg per district and crop, and running accepted-order totals. | 5 | 5 |
| D9 | Orders & Reservations | Orders, snapshot of order terms, status history, reservations, payment status, delivery status, acceptance, quantity adjustments. | 5, 6, 7, 8 | 3, 5, 6, 7, 8, 9, 11 |
| D10 | Payments & Invoices | Payment transactions (pending, verified), invoices and receipts. No card or wallet credentials are stored. | 7 | 7, 11 |
| D11 | Refunds | Refund records. | 7 | 9, 11 |
| D12 | Delivery & Shipments | Delivery locations and routes, charge, schedule, pickup details and records, partner, vehicle, assignment, shipment timeline, proof of receipt. | 8 | 6, 7, 8, 11 |
| D13 | Complaints | Complaints with buyer evidence, farmer response, admin resolution. | 8 | 8, 9 |
| D14 | Payout Details & Settlements | Verified payout details (mobile wallet or bank), settlement statements, payout eligibility, payout status and reference. | 9 | 9, 11 |
| D15 | Price Entries | Retail and farm-gate price entries: type, crop, market, price, unit, date, source, expired flag, correction history. | 10 | 2, 10, 13 |
| D16 | Demand Requests & Offers | Buyer demand requests and farmer offers, with status. | 13 | 4, 13 |
| D17 | Notifications & Support Requests | Notifications to users, support requests and replies. | 1, 3, 4, 5, 6, 7, 8, 9, 11 | - |
| D18 | Business Settings | Fees, commission rate, acceptance, inspection and aggregation periods, delivery coverage, promotions, price freshness window, savings assumptions. | 11, 13 | 5, 6, 7, 8, 9, 10, 13 |
| D19 | Audit History | Audit entries for significant actions: who, when, why. | 1, 3, 4, 5, 7, 8, 9, 10, 11, 13 | - |

### Status values seen in the flows

These need enums or status columns in the schema. Every value here comes from the FR list or the flows.

| Record | Status values |
|---|---|
| Farmer or buyer application (D2) | Pending, Approved, Rejected, Correction Requested (FR-3c) |
| Listing (D4) | Pending Approval, Live (approved), Rejected, Changes Requested, Paused, Archived. Stock shows Out of Stock at zero (FR-9i) |
| Order (D9) | Awaiting Payment after threshold confirmation (FR-17b). Other order values come from FR-20 to FR-22. Order, payment, delivery, refund and payout statuses are tracked **separately** (FR-21b) |
| Payment (D10) | Pending, Paid, Refunded. A failed payment leaves the order Awaiting Payment (FR-24f) |
| Refund (D11) | Requested, Approved, Processed, Failed (FR-25d) |
| Shipment (D12) | Scheduled, Picked Up, In Transit, Delivery Attempted, Delivered, Delivery Exception (FR-29a) |
| Payout (D14) | Pending, Processing, Paid, Failed, Reversed. A payout held for an open complaint stays Pending (FR-32b) |
| Demand request (D16) | Open, Expired, Closed. Offers can be withdrawn |
| Reports and support requests (D7, D17) | Tracked status (FR-15b, FR-37d). Values are not fixed in the FR list |

## 3. System overview (Level 1 in text)

| Module | Name | FRs |
|---|---|---|
| 1 | Authentication and Accounts | FR-1 to FR-4 |
| 2 | Navigation and Discovery | FR-5 to FR-7 |
| 3 | Crop Listings | FR-8 to FR-12 |
| 4 | Communication | FR-13 to FR-15 |
| 5 | Aggregation / Minimum Quantity Engine | FR-16 to FR-18 |
| 6 | Orders | FR-19 to FR-22 |
| 7 | Checkout and Payment | FR-23 to FR-25 |
| 8 | Delivery and Logistics | FR-26 to FR-30 |
| 9 | Farmer Payout | FR-31, FR-32 |
| 10 | Retail Price Information | FR-33, FR-34 |
| 11 | Administration and Operations | FR-35 to FR-38 |
| 13 | Demand and Savings Insight | FR-41, FR-42 |
| 12 | Cross-Cutting Requirements | FR-39, FR-40 |

```mermaid
flowchart LR
  M1[1 Accounts] --> M2[2 Browse]
  M1 --> M3[3 Listings]
  M3 --> M2
  M2 --> M4[4 Chat]
  M2 --> M6[6 Orders]
  M4 --> M6
  M6 --> M5[5 Aggregation]
  M5 --> M7[7 Payment]
  M6 --> M7
  M7 --> M8[8 Delivery]
  M8 --> M9[9 Payout]
  M10[10 Retail Price] --> M2
  M13[13 Demand] --> M4
  M13 --> M6
  M11[11 Admin] -.manages.-> M1
  M11 -.manages.-> M3
  M11 -.manages.-> M5
  M11 -.manages.-> M7
```

Cross-module calls to remember when designing the schema and API:

- Module 6 and Module 8 can ask Module 7 to **issue a refund** (7.6).
- Module 13 uses Module 4 to **mask phone numbers** in demand and offer text (4.2) and to **start a chat** (4.1), and Module 6 to **create an order** from an offer (6.1).
- Module 11 receives events from every other module to **write audit entries** (11.3) and **send notifications** (11.4).
- Module 10 prices feed the Module 2 sidebar and the Module 13 price gap view.

## 4. Module flows

### Module 1: Authentication and Accounts (FR-1 to FR-4)

**Purpose:** Create accounts, log in, recover access, apply to become a Farmer or Business Buyer, and let admins approve, suspend or ban users.

**Main flow:**

```mermaid
flowchart TD
  N0["Register"]
  N1["Verify Email"]
  N0 --> N1
  N2["Login"]
  N1 --> N2
  S2["Password Recovery"]:::alt
  N2 -.-> S2
  N3["Profile & Addresses"]
  N2 --> N3
  N4["Apply as Farmer / Buyer"]
  N3 --> N4
  N5["Admin Approval"]
  N4 --> N5
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 1.1 Register & Log In (FR-1a, 1b, 1c, 1g)

- **In:** User (any role): Google or email sign-up, login, logout; Google Sign-In: Verified Google identity
- **Out:** Google Sign-In: Sign-in request; D1 Users & Accounts: Account (one per email); Email Service (Brevo / Nodemailer): Verification email request; User (any role): Session, login result
- **Reads:** D1 Users & Accounts
- **Writes:** D1 Users & Accounts

#### 1.2 Verify Email & Recover Account (FR-1b, 1d)

- **In:** User (any role): Verification link, reset request
- **Out:** D1 Users & Accounts: Email verified, new credentials; Email Service (Brevo / Nodemailer): Reset email request; User (any role): Recovery confirmation
- **Reads:** none
- **Writes:** D1 Users & Accounts

#### 1.3 Manage Profile & Addresses (FR-1e, 1f, 3f, 3g)

- **In:** User (any role): Profile, mobile number, addresses
- **Out:** D1 Users & Accounts: Profile and addresses
- **Reads:** D1 Users & Accounts
- **Writes:** D1 Users & Accounts

#### 1.4 Submit Farmer or Buyer Application (FR-2c, 3a, 3c, 3d, 4a, 4c, 4e)

- **In:** General User: Farmer details and card, or business details
- **Out:** D2 Verification Records: Application and documents; General User: Application status
- **Reads:** D2 Verification Records
- **Writes:** D2 Verification Records

#### 1.5 Review Applications (FR-3b, 3e, 4b)

- **In:** D2 Verification Records: Pending applications and documents; Administrator: Approve, reject or request corrections
- **Out:** D2 Verification Records: Decision and reason; D1 Users & Accounts: Role and approval status; D17 Notifications & Support Requests: Result notice; D19 Audit History: Audit record
- **Reads:** D2 Verification Records
- **Writes:** D1 Users & Accounts, D2 Verification Records, D17 Notifications & Support Requests, D19 Audit History

#### 1.6 Manage Staff & Suspensions (FR-2d, 2e, 2f, 3h)

- **In:** Administrator: Create staff, suspend, ban, reinstate
- **Out:** D1 Users & Accounts: Staff accounts, restrictions; D4 Listings: Hide or restore live listings; D19 Audit History: Audit record
- **Reads:** none
- **Writes:** D1 Users & Accounts, D4 Listings, D19 Audit History

#### 1.7 Enforce Role-Based Access (FR-2a, 2b)

- **In:** User (any role): Request with session; D1 Users & Accounts: Role and approval status
- **Out:** User (any role): Access allowed or denied
- **Reads:** D1 Users & Accounts
- **Writes:** none


### Module 2: Navigation and Discovery (FR-5 to FR-7)

**Purpose:** Let anyone browse by district and upazila, search and filter crops, and open listing details.

**Main flow:**

```mermaid
flowchart TD
  N0["Select District"]
  N1["Browse Crops"]
  N0 --> N1
  N2["Search & Filter"]
  N1 --> N2
  N3["View Listing Details"]
  N2 --> N3
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 2.1 Show Districts & Upazilas (FR-5a, 5b, 5e)

- **In:** Logged-in User (any role): Selected district or upazila; D3 Crop & Location Master Data: 64 districts, upazilas
- **Out:** Logged-in User (any role): District cards, upazila list
- **Reads:** D3 Crop & Location Master Data
- **Writes:** none

#### 2.2 Show Upazila Page (FR-5c, 5d)

- **In:** Logged-in User (any role): Selected upazila; D4 Listings: Live listings in upazila; D15 Price Entries: Current retail prices
- **Out:** Logged-in User (any role): Listings and retail-price sidebar
- **Reads:** D4 Listings, D15 Price Entries
- **Writes:** none

#### 2.3 Search & Filter Crops (FR-6a to 6d)

- **In:** Logged-in User (any role): Crop name (Bengali or English), filters; D3 Crop & Location Master Data: Crop names, alternative names; D4 Listings: Live listings, including unpriced
- **Out:** Logged-in User (any role): Matching listings
- **Reads:** D3 Crop & Location Master Data, D4 Listings
- **Writes:** none

#### 2.4 Show Listing Details (FR-7a to 7e)

- **In:** Logged-in User (any role): Selected listing; D4 Listings: Listing data; D5 Image Storage (Cloud): Photographs; D1 Users & Accounts: Farmer name, location, verified flag
- **Out:** Logged-in User (any role): Details, 'Price negotiable', farmer-provided grade
- **Reads:** D1 Users & Accounts, D4 Listings, D5 Image Storage (Cloud)
- **Writes:** none


### Module 3: Crop Listings (FR-8 to FR-12)

**Purpose:** Let farmers create listings with photos, run the AI image check, and publish only after admin approval.

**Main flow:**

```mermaid
flowchart TD
  N0["Create Listing"]
  N1["Upload Photos"]
  N0 --> N1
  N2["AI Image Check"]
  N1 --> N2
  N3["Submit for Approval"]
  N2 --> N3
  N4["Admin Review"]
  N3 --> N4
  S4["Reject / Changes Requested"]:::alt
  N4 -.-> S4
  N5["Listing Goes Live"]
  N4 --> N5
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 3.1 Create & Edit Listing (FR-8a, 8e, 9a to 9i)

- **In:** Farmer: Crop, quantity, unit, price, grade, location; D3 Crop & Location Master Data: Crop list, units
- **Out:** D4 Listings: Draft listing
- **Reads:** D3 Crop & Location Master Data
- **Writes:** D4 Listings

#### 3.2 Upload & Validate Images (FR-10a to 10g)

- **In:** Farmer: Photos (camera or gallery)
- **Out:** D5 Image Storage (Cloud): Compressed images, GPS, time; Farmer: Upload failure, retry prompt; 3.3: Validated image, crop name
- **Reads:** none
- **Writes:** D5 Image Storage (Cloud)

#### 3.3 Run AI Image Check (FR-11a to 11f)

- **In:** 3.2: Validated image, crop name; AI Image Check Service: Match, mismatch, uncertain, failed
- **Out:** AI Image Check Service: Image and crop name; D4 Listings: AI result, flag; Farmer: Correct image or send to review
- **Reads:** none
- **Writes:** D4 Listings

#### 3.4 Submit Listing for Approval (FR-8b, 12a, 12b)

- **In:** Farmer: Publish request; D4 Listings: Draft or edited listing
- **Out:** D4 Listings: Status: Pending Approval
- **Reads:** D4 Listings
- **Writes:** D4 Listings

#### 3.5 Review & Approve Listings (FR-11d, 12c, 12d)

- **In:** D4 Listings: Pending listings, AI results; D5 Image Storage (Cloud): Images, GPS flag; Administrator: Approve, reject or request changes
- **Out:** D4 Listings: Live, Rejected or Changes Requested; D17 Notifications & Support Requests: Review result notice; D19 Audit History: Audit record
- **Reads:** D4 Listings, D5 Image Storage (Cloud)
- **Writes:** D4 Listings, D17 Notifications & Support Requests, D19 Audit History

#### 3.6 Pause, Archive & Update Stock (FR-8c, 8d, 9i)

- **In:** Farmer: Pause, archive, stock change; D9 Orders & Reservations: Reserved quantities
- **Out:** D4 Listings: Status, available quantity
- **Reads:** D9 Orders & Reservations
- **Writes:** D4 Listings


### Module 4: Communication (FR-13 to FR-15)

**Purpose:** Private buyer-farmer chat with phone numbers and links masked, plus reporting and blocking.

**Main flow:**

```mermaid
flowchart TD
  N0["Start Chat"]
  N1["Hide Phone Numbers & Links"]
  N0 --> N1
  N2["Deliver Message"]
  N1 --> N2
  N3["Report / Block User"]
  N2 --> N3
  S3["Admin Reviews"]:::alt
  N3 -.-> S3
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 4.1 Start Chat & Send Message (FR-13a to 13c, 13g)

- **In:** Business Buyer: Start chat (listing or offer), message; Farmer: Reply; D4 Listings: Listing reference; D16 Demand Requests & Offers: Offer reference; D7 Reports & Blocks: Block list; D1 Users & Accounts: Buyer approval status
- **Out:** 4.2: Raw message text
- **Reads:** D1 Users & Accounts, D4 Listings, D7 Reports & Blocks, D16 Demand Requests & Offers
- **Writes:** none

#### 4.2 Mask Phone Numbers & Links (FR-14a to 14f)

- **In:** 4.1: Raw message text
- **Out:** 4.3: Masked message; D7 Reports & Blocks: Masking events
- **Reads:** none
- **Writes:** D7 Reports & Blocks

#### 4.3 Store & Deliver Messages (FR-13d, 13e)

- **In:** 4.2: Masked message
- **Out:** D6 Conversations & Messages: Messages with timestamps; Business Buyer: Message, masked-content notice; Farmer: Message, masked-content notice; D17 Notifications & Support Requests: New message notice
- **Reads:** D6 Conversations & Messages
- **Writes:** D6 Conversations & Messages, D17 Notifications & Support Requests

#### 4.4 Report & Block Users (FR-15a, 15c, 15d)

- **In:** Business Buyer: Report, block or unblock; Farmer: Report, block or unblock
- **Out:** D7 Reports & Blocks: Reports, block list
- **Reads:** none
- **Writes:** D7 Reports & Blocks

#### 4.5 Review Reports & Chats (FR-13f, 14e, 15b)

- **In:** D7 Reports & Blocks: Reports, masking events; D6 Conversations & Messages: Linked conversation; Administrator: Action and outcome
- **Out:** D7 Reports & Blocks: Report outcome; D17 Notifications & Support Requests: Outcome notice to reporter; D19 Audit History: Audit, incl. chat access
- **Reads:** D6 Conversations & Messages, D7 Reports & Blocks
- **Writes:** D7 Reports & Blocks, D17 Notifications & Support Requests, D19 Audit History


### Module 5: Aggregation / Minimum Quantity Engine (FR-16 to FR-18)

**Purpose:** Add up accepted orders per district and crop, and confirm them automatically when the admin-set minimum quantity is reached.

**Main flow:**

```mermaid
flowchart TD
  N0["Admin Sets Min Quantity"]
  N1["Add Up Accepted Orders"]
  N0 --> N1
  N2["Target Reached?"]
  N1 --> N2
  S2["Not reached: wait or cancel"]:::alt
  N2 -.-> S2
  N3["Orders Confirmed"]
  N2 --> N3
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 5.1 Set Thresholds (FR-16a to 16d)

- **In:** Administrator: District, crop, minimum kg; D3 Crop & Location Master Data: Districts, crops
- **Out:** D8 Thresholds & Aggregation Totals: Thresholds; D19 Audit History: Audit record
- **Reads:** D3 Crop & Location Master Data
- **Writes:** D8 Thresholds & Aggregation Totals, D19 Audit History

#### 5.2 Total Accepted Orders (FR-16b, 17a, 17d)

- **In:** D9 Orders & Reservations: Accepted orders (quantity, unit, district); D3 Crop & Location Master Data: Unit to kg table; D8 Thresholds & Aggregation Totals: Thresholds
- **Out:** D8 Thresholds & Aggregation Totals: Totals per district and crop
- **Reads:** D3 Crop & Location Master Data, D8 Thresholds & Aggregation Totals, D9 Orders & Reservations
- **Writes:** D8 Thresholds & Aggregation Totals

#### 5.3 Confirm Orders at Threshold (FR-17b, 17c, 17e, 17f)

- **In:** D8 Thresholds & Aggregation Totals: Total vs threshold
- **Out:** D9 Orders & Reservations: Orders confirmed: Awaiting Payment; Logistics Operator: Threshold-reached alert; D17 Notifications & Support Requests: Order confirmed notices
- **Reads:** D8 Thresholds & Aggregation Totals
- **Writes:** D9 Orders & Reservations, D17 Notifications & Support Requests

#### 5.4 Show Aggregation Progress (FR-18a)

- **In:** Business Buyer: View progress; D8 Thresholds & Aggregation Totals: Total and threshold (450 / 500 kg)
- **Out:** Business Buyer: Aggregation progress
- **Reads:** D8 Thresholds & Aggregation Totals
- **Writes:** none

#### 5.5 Handle Shortfall at Deadline (FR-18b, 18c)

- **In:** D18 Business Settings: Aggregation deadline, wait period; D8 Thresholds & Aggregation Totals: Unmet thresholds; D9 Orders & Reservations: Waiting orders; Business Buyer: Wait or cancel choice
- **Out:** Business Buyer: Wait or cancel prompt; D9 Orders & Reservations: Wait extended, or cancelled and stock released
- **Reads:** D8 Thresholds & Aggregation Totals, D9 Orders & Reservations, D18 Business Settings
- **Writes:** D9 Orders & Reservations


### Module 6: Orders (FR-19 to FR-22)

**Purpose:** Buyer places an order, farmer accepts, rejects or proposes changes, stock is reserved, and orders can be cancelled or rescheduled.

**Main flow:**

```mermaid
flowchart TD
  N0["Buyer Places Order"]
  N1["Farmer Accepts / Rejects"]
  N0 --> N1
  S1["Proposes Change"]:::alt
  N1 -.-> S1
  N2["Stock Reserved"]
  N1 --> N2
  N3["Order Confirmed"]
  N2 --> N3
  N4["Cancel / Reschedule"]
  N3 --> N4
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 6.1 Create & Validate Order Request (FR-19a to 19e, 20a, 26b)

- **In:** Business Buyer: Quantity, unit, price, address, date; D4 Listings: Stock, minimum quantity, asking price; D1 Users & Accounts: Buyer approval status; D12 Delivery & Shipments: Supported routes
- **Out:** Business Buyer: Validation errors, order placed; Farmer: New order request; 6.5: Validated order
- **Reads:** D1 Users & Accounts, D4 Listings, D12 Delivery & Shipments
- **Writes:** none

#### 6.2 Record Farmer Response (FR-20b, 20c)

- **In:** Farmer: Accept, reject or propose changes; D18 Business Settings: Acceptance period
- **Out:** 6.4: Accepted quantity; Business Buyer: Proposed changes; 6.5: Status update
- **Reads:** D18 Business Settings
- **Writes:** none

#### 6.3 Confirm Proposed Changes (FR-20d)

- **In:** Business Buyer: Confirm or decline changes
- **Out:** 6.4: Confirmed quantity; 6.5: Agreed changes
- **Reads:** none
- **Writes:** none

#### 6.4 Reserve & Release Stock (FR-20e to 20g)

- **In:** 6.2: Accepted quantity; 6.3: Confirmed quantity; 6.6: Release stock
- **Out:** D4 Listings: Reserve or restore available quantity; D9 Orders & Reservations: Reservations; D17 Notifications & Support Requests: Expiry notices
- **Reads:** D9 Orders & Reservations
- **Writes:** D4 Listings, D9 Orders & Reservations, D17 Notifications & Support Requests

#### 6.5 Keep Snapshot & Status History (FR-21a to 21d)

- **In:** 6.1: Validated order; 6.2: Status update; 6.3: Agreed changes
- **Out:** D9 Orders & Reservations: Order snapshot, status history
- **Reads:** none
- **Writes:** D9 Orders & Reservations

#### 6.6 Cancel & Reschedule Orders (FR-22a to 22f)

- **In:** Business Buyer: Cancellation request; Farmer: Cancellation request; Administrator: Cancellation decision, reschedule; D9 Orders & Reservations: Order stage
- **Out:** D9 Orders & Reservations: Cancelled, released; 6.4: Release stock; D17 Notifications & Support Requests: Cancellation, reschedule notices; 7.6 Issue Refund (Module 7): Refund request
- **Reads:** D9 Orders & Reservations
- **Writes:** D9 Orders & Reservations, D17 Notifications & Support Requests


### Module 7: Checkout and Payment (FR-23 to FR-25)

**Purpose:** Show the price breakdown, take online payment through the gateway, record it once, issue invoices, and handle refunds. The buyer pays all transport cost.

**Main flow:**

```mermaid
flowchart TD
  N0["Checkout Summary"]
  N1["Confirm Terms"]
  N0 --> N1
  N2["Pay Online"]
  N1 --> N2
  N3["Payment Verified"]
  N2 --> N3
  S3["Late Payment Check"]:::alt
  N3 -.-> S3
  N4["Invoice & Receipt"]
  N3 --> N4
  N5["Refund (if needed)"]
  N4 --> N5
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 7.1 Prepare Checkout (FR-23a to 23c)

- **In:** D9 Orders & Reservations: Order, agreed price, status; D12 Delivery & Shipments: Delivery charge, schedule; D18 Business Settings: Platform charges, promotions
- **Out:** Business Buyer: Price breakdown (BDT); 7.2: Payable amount, if enabled
- **Reads:** D9 Orders & Reservations, D12 Delivery & Shipments, D18 Business Settings
- **Writes:** none

#### 7.2 Confirm Terms & Start Payment (FR-23d to 23g)

- **In:** 7.1: Payable amount, if enabled; Business Buyer: Confirm amount and terms
- **Out:** Payment Gateway: Payment request; D10 Payments & Invoices: Pending transaction
- **Reads:** none
- **Writes:** D10 Payments & Invoices

#### 7.3 Verify & Record Payment (FR-24a to 24c, 24f)

- **In:** Payment Gateway: Provider response; D10 Payments & Invoices: Pending transactions
- **Out:** D10 Payments & Invoices: Verified payment (applied once); D9 Orders & Reservations: Payment status: Paid; Business Buyer: Payment result; D17 Notifications & Support Requests: Payment notices
- **Reads:** D10 Payments & Invoices
- **Writes:** D9 Orders & Reservations, D10 Payments & Invoices, D17 Notifications & Support Requests

#### 7.4 Reconcile Late Payments (FR-24d)

- **In:** D10 Payments & Invoices: Late or unmatched payments; D4 Listings: Stock availability
- **Out:** D9 Orders & Reservations: Reinstate order; Administrator: Flag: refund or reinstate
- **Reads:** D4 Listings, D10 Payments & Invoices
- **Writes:** D9 Orders & Reservations

#### 7.5 Generate Invoice & Receipt (FR-24e)

- **In:** D10 Payments & Invoices: Payment record; D9 Orders & Reservations: Order snapshot
- **Out:** Business Buyer: Invoice and receipt (download)
- **Reads:** D9 Orders & Reservations, D10 Payments & Invoices
- **Writes:** none

#### 7.6 Issue Refund (FR-25a to 25e)

- **In:** Administrator: Refund amount and reason; D10 Payments & Invoices: Original payment; Payment Gateway: Refund outcome
- **Out:** Payment Gateway: Refund request; D11 Refunds: Refund record; D9 Orders & Reservations: Payment status: Refunded; D17 Notifications & Support Requests: Refund notice; D19 Audit History: Audit record
- **Reads:** D10 Payments & Invoices
- **Writes:** D9 Orders & Reservations, D11 Refunds, D17 Notifications & Support Requests, D19 Audit History


### Module 8: Delivery and Logistics (FR-26 to FR-30)

**Purpose:** Set delivery charge and schedule, assign a delivery partner, record pickup and quantity changes, track shipment, and handle acceptance and complaints.

**Main flow:**

```mermaid
flowchart TD
  N0["Set Delivery Charge"]
  N1["Assign Delivery Partner"]
  N0 --> N1
  N2["Farmer Prepares Pickup"]
  N1 --> N2
  N3["Pickup Record"]
  N2 --> N3
  N4["Shipment Status"]
  N3 --> N4
  N5["Buyer Accepts"]
  N4 --> N5
  S5["Complaint"]:::alt
  N5 -.-> S5
  N6["Complaint Resolved"]
  N5 --> N6
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 8.1 Set Delivery Locations, Charge & Schedule (FR-26a to 26d)

- **In:** Administrator: Supported locations and routes; Logistics Operator: Charge and schedule per order; D18 Business Settings: Delivery coverage, fees
- **Out:** D12 Delivery & Shipments: Locations, charge, schedule; Business Buyer: Confirmed charge and schedule
- **Reads:** D18 Business Settings
- **Writes:** D12 Delivery & Shipments

#### 8.2 Prepare Pickup (FR-27c to 27e)

- **In:** Farmer: Pickup location, window, packaging, count, ready
- **Out:** D12 Delivery & Shipments: Pickup details, Ready for Pickup
- **Reads:** none
- **Writes:** D12 Delivery & Shipments

#### 8.3 Assign Delivery Partner (FR-27a, 27b, 27f)

- **In:** D9 Orders & Reservations: Paid orders; Logistics Operator: Partner, vehicle, assignment
- **Out:** D12 Delivery & Shipments: Assignment; D17 Notifications & Support Requests: Assignment notices
- **Reads:** D9 Orders & Reservations
- **Writes:** D12 Delivery & Shipments, D17 Notifications & Support Requests

#### 8.4 Record Pickup & Quantity Adjustment (FR-28a to 28g)

- **In:** Logistics Operator: Time, count, actual quantity, grade, evidence; D12 Delivery & Shipments: Pickup details; Business Buyer: Approve or decline extra charge
- **Out:** D12 Delivery & Shipments: Pickup record; Business Buyer: Extra-charge approval request; D9 Orders & Reservations: Quantity adjustment; 7.6 Issue Refund (Module 7): Shortage refund or adjustment
- **Reads:** D12 Delivery & Shipments
- **Writes:** D9 Orders & Reservations, D12 Delivery & Shipments

#### 8.5 Update Shipment Status & Proof (FR-29a to 29e)

- **In:** Logistics Operator: Status, reason, proof of receipt
- **Out:** D12 Delivery & Shipments: Shipment timeline; D9 Orders & Reservations: Delivery status; Farmer: Shipment timeline; Business Buyer: Shipment timeline
- **Reads:** none
- **Writes:** D9 Orders & Reservations, D12 Delivery & Shipments

#### 8.6 Inspect, Accept or Complain (FR-30a to 30d, 30g)

- **In:** Business Buyer: Accept, or complaint with evidence; D9 Orders & Reservations: Delivered orders; D18 Business Settings: Inspection period
- **Out:** D9 Orders & Reservations: Acceptance (explicit or automatic); D13 Complaints: Complaint and evidence
- **Reads:** D9 Orders & Reservations, D18 Business Settings
- **Writes:** D9 Orders & Reservations, D13 Complaints

#### 8.7 Resolve Complaint (FR-30e, 30f, 30h)

- **In:** D13 Complaints: Complaint and evidence; Farmer: Response and evidence; Administrator: Resolution and reason
- **Out:** D13 Complaints: Resolution; D9 Orders & Reservations: Payout hold released; 7.6 Issue Refund (Module 7): Refund or adjustment; D19 Audit History: Audit record
- **Reads:** D13 Complaints
- **Writes:** D9 Orders & Reservations, D13 Complaints, D19 Audit History


### Module 9: Farmer Payout (FR-31, FR-32)

**Purpose:** Collect farmer payout details, calculate net payable (product value minus refunds and commission), check eligibility, record payouts, and show history.

**Main flow:**

```mermaid
flowchart TD
  N0["Delivery Accepted"]
  N1["Calculate Settlement"]
  N0 --> N1
  N2["Admin Pays Farmer"]
  N1 --> N2
  N3["Record Payout"]
  N2 --> N3
  N4["Farmer Sees History"]
  N3 --> N4
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 9.1 Collect & Verify Payout Details (FR-31a to 31c)

- **In:** Farmer: Mobile wallet or bank details; Administrator: Verification decision
- **Out:** D14 Payout Details & Settlements: Verified payout details
- **Reads:** none
- **Writes:** D14 Payout Details & Settlements

#### 9.2 Calculate Net Payable (FR-31d to 31f, 31h)

- **In:** D9 Orders & Reservations: Product value, agreed price, actual quantity; D11 Refunds: Refunds and adjustments; D18 Business Settings: Commission rate
- **Out:** D14 Payout Details & Settlements: Settlement statement
- **Reads:** D9 Orders & Reservations, D11 Refunds, D18 Business Settings
- **Writes:** D14 Payout Details & Settlements

#### 9.3 Check Payout Eligibility (FR-31g, 30h)

- **In:** D9 Orders & Reservations: Acceptance status; D13 Complaints: Open complaints; D14 Payout Details & Settlements: Settlements
- **Out:** D14 Payout Details & Settlements: Eligible or held; Administrator: Payouts due
- **Reads:** D9 Orders & Reservations, D13 Complaints, D14 Payout Details & Settlements
- **Writes:** D14 Payout Details & Settlements

#### 9.4 Record Payout (FR-32a to 32d)

- **In:** Administrator: Amount, channel reference, date; D14 Payout Details & Settlements: Eligible settlements, verified details
- **Out:** D14 Payout Details & Settlements: Payout status: Paid, Failed, Reversed; D17 Notifications & Support Requests: Payout notice; D19 Audit History: Audit record
- **Reads:** D14 Payout Details & Settlements
- **Writes:** D14 Payout Details & Settlements, D17 Notifications & Support Requests, D19 Audit History

#### 9.5 Show Settlements & History (FR-32e, 32f)

- **In:** Farmer: View request; D14 Payout Details & Settlements: Breakdown, payout history
- **Out:** Farmer: Settlement breakdown, payout history
- **Reads:** D14 Payout Details & Settlements
- **Writes:** none


### Module 10: Retail Price Information (FR-33, FR-34)

**Purpose:** Admin enters retail price entries that appear as a sidebar on the upazila page and expire automatically.

**Main flow:**

```mermaid
flowchart TD
  N0["Admin Adds Price"]
  N1["Price Shown to Users"]
  N0 --> N1
  N2["Farmer Compares"]
  N1 --> N2
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 10.1 Add Price Entry (FR-34a, 34f)

- **In:** Administrator: Type, crop, market, price, unit, date, source; D3 Crop & Location Master Data: Crops, markets, units
- **Out:** D15 Price Entries: Price entry; D19 Audit History: Audit record
- **Reads:** D3 Crop & Location Master Data
- **Writes:** D15 Price Entries, D19 Audit History

#### 10.2 Correct or Expire Entry (FR-34b, 34c)

- **In:** Administrator: Correction or expiry; D15 Price Entries: Existing entry
- **Out:** D15 Price Entries: Corrected (history kept) or expired; D19 Audit History: Audit record
- **Reads:** D15 Price Entries
- **Writes:** D15 Price Entries, D19 Audit History

#### 10.3 Auto-Expire Old Entries (FR-34d)

- **In:** D18 Business Settings: Freshness window; D15 Price Entries: Entries and dates
- **Out:** D15 Price Entries: Mark expired
- **Reads:** D15 Price Entries, D18 Business Settings
- **Writes:** D15 Price Entries

#### 10.4 Show Retail-Price Sidebar (FR-33a to 33d, 34e)

- **In:** Logged-in User (any role): Open upazila page; D4 Listings: Crops listed in upazila; D15 Price Entries: Current retail entries
- **Out:** Logged-in User (any role): Sidebar, or 'No recent price information'
- **Reads:** D4 Listings, D15 Price Entries
- **Writes:** none


### Module 11: Administration and Operations (FR-35 to FR-38)

**Purpose:** Role dashboards, master data, audit history, notifications, support requests, business settings, reconciliation and reports.

**Main flow:**

```mermaid
flowchart TD
  N0["Dashboards"]
  N1["Master Data"]
  N0 --> N1
  N2["Notifications"]
  N1 --> N2
  N3["Support Requests"]
  N2 --> N3
  N4["Audit History"]
  N3 --> N4
  N5["Reports"]
  N4 --> N5
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 11.1 Show Role Dashboards (FR-35a to 35e)

- **In:** D4 Listings: Listings; D9 Orders & Reservations: Orders; D12 Delivery & Shipments: Shipments; D14 Payout Details & Settlements: Payouts
- **Out:** Farmer: Farmer dashboard; Business Buyer: Buyer dashboard; Logistics Operator: Operator dashboard; Administrator: Administrator dashboard
- **Reads:** D4 Listings, D9 Orders & Reservations, D12 Delivery & Shipments, D14 Payout Details & Settlements
- **Writes:** none

#### 11.2 Maintain Master Data (FR-36g)

- **In:** Administrator: Crops (Bengali, English), units, districts, markets
- **Out:** D3 Crop & Location Master Data: Master data
- **Reads:** none
- **Writes:** D3 Crop & Location Master Data

#### 11.3 Record Audit History (FR-36h)

- **In:** Processes in modules 1 to 10 and 13: Significant actions (user, time, reason); Administrator: Audit query
- **Out:** D19 Audit History: Audit entries; Administrator: Audit history view
- **Reads:** none
- **Writes:** D19 Audit History

#### 11.4 Send Notifications (FR-37a, 37b)

- **In:** Processes in modules 1 to 10 and 13: Events (verification, order, payment...)
- **Out:** D17 Notifications & Support Requests: Notifications
- **Reads:** none
- **Writes:** D17 Notifications & Support Requests

#### 11.5 Handle Support Requests (FR-37c, 37d)

- **In:** Farmer: Support request; Business Buyer: Support request; Administrator: Reply, status; D9 Orders & Reservations: Order reference
- **Out:** D17 Notifications & Support Requests: Requests and replies
- **Reads:** D9 Orders & Reservations, D17 Notifications & Support Requests
- **Writes:** D17 Notifications & Support Requests

#### 11.6 Maintain Business Settings (FR-38a, 38b)

- **In:** Administrator: Fees, commission, periods, coverage, policies
- **Out:** D18 Business Settings: Settings (new orders only); D19 Audit History: Audit record
- **Reads:** none
- **Writes:** D18 Business Settings, D19 Audit History

#### 11.7 Reconcile Payments, Refunds & Payouts (FR-38c)

- **In:** D10 Payments & Invoices: Payment records; D11 Refunds: Refund records; D14 Payout Details & Settlements: Payout records; Payment Gateway: Provider records; Administrator: Resolution notes
- **Out:** Administrator: Discrepancy list
- **Reads:** D10 Payments & Invoices, D11 Refunds, D14 Payout Details & Settlements
- **Writes:** none

#### 11.8 Generate Reports (FR-38d)

- **In:** Administrator: Report request, date range; D9 Orders & Reservations: Order data
- **Out:** Administrator: Reports, CSV export
- **Reads:** D9 Orders & Reservations
- **Writes:** none


### Module 13: Demand and Savings Insight (FR-41, FR-42)

**Purpose:** Buyers post demand requests, farmers send offers, and any user can see the price gap and estimated savings.

**Main flow:**

```mermaid
flowchart TD
  N0["Buyer Posts Demand"]
  N1["Farmer Sees Request"]
  N0 --> N1
  N2["Farmer Sends Offer"]
  N1 --> N2
  N3["Buyer Picks Offer"]
  N2 --> N3
  S3["Chat / Order"]:::alt
  N3 -.-> S3
  N4["Price Gap & Savings"]
  N3 --> N4
  classDef alt fill:#dbeafe,stroke:#1f5ea8
```

**Processes and data:**

#### 13.1 Post Demand Request (FR-41a, 41h)

- **In:** Business Buyer: Crop, quantity, unit, district, date, max price, notes; D1 Users & Accounts: Buyer approval status
- **Out:** 4.2 Mask Phone Numbers & Links (Module 4): Notes text; D16 Demand Requests & Offers: Demand request
- **Reads:** D1 Users & Accounts
- **Writes:** D16 Demand Requests & Offers

#### 13.2 Browse Open Demand Requests (FR-41b)

- **In:** Farmer: District and crop filters; D16 Demand Requests & Offers: Open requests
- **Out:** Farmer: Open requests (no contact details)
- **Reads:** D16 Demand Requests & Offers
- **Writes:** none

#### 13.3 Submit or Withdraw Offer (FR-41c, 41h)

- **In:** Farmer: Offer: quantity, price, date, listing link; D4 Listings: Own listings
- **Out:** 4.2 Mask Phone Numbers & Links (Module 4): Offer text; D16 Demand Requests & Offers: Offer, or withdrawal
- **Reads:** D4 Listings
- **Writes:** D16 Demand Requests & Offers

#### 13.4 View Offers & Choose Action (FR-41d to 41f)

- **In:** Business Buyer: Selected offer; D16 Demand Requests & Offers: Offers (buyer and offering farmer only)
- **Out:** Business Buyer: Offers received; 4.1 Start Chat (Module 4): Offer reference: start chat; 6.1 Create Order Request (Module 6): Offer reference: create order
- **Reads:** D16 Demand Requests & Offers
- **Writes:** none

#### 13.5 Expire & Close Requests (FR-41g)

- **In:** D16 Demand Requests & Offers: Required-by dates; Business Buyer: Close request
- **Out:** D16 Demand Requests & Offers: Status: Expired or Closed
- **Reads:** D16 Demand Requests & Offers
- **Writes:** D16 Demand Requests & Offers

#### 13.6 Calculate Price Gap & Savings (FR-42a to 42c, 42e to 42i)

- **In:** Logged-in User (any role): Crop, sample quantity; D15 Price Entries: Farm-gate and retail prices; D4 Listings: Live priced listings (median); D18 Business Settings: Assumptions, commission rate
- **Out:** Logged-in User (any role): Price gap and earnings comparison (estimate)
- **Reads:** D4 Listings, D15 Price Entries, D18 Business Settings
- **Writes:** none

#### 13.7 Maintain Savings Assumptions (FR-42d)

- **In:** Administrator: Assumptions, default sample quantity, minimum listings
- **Out:** D18 Business Settings: Savings assumptions; D19 Audit History: Audit record
- **Reads:** none
- **Writes:** D18 Business Settings, D19 Audit History


### Module 12: Cross-Cutting Requirements (FR-39, FR-40)

**Purpose:** Rules that apply to every module. They have no flow of their own, but they shape the schema, API and frontend.

**Localisation and responsive design (FR-39):**

- Bengali interface with an English option. Crop and place names are stored in both languages (D3).
- All money is BDT with explicit units (for example BDT per kg). Store amounts as exact decimals, not floats.
- All dates and times are shown in Asia/Dhaka (UTC+6). Store timestamps with time zone.
- Mobile-first design. Lists are paginated and images compressed.

**Security and data protection (FR-40):**

- HTTPS everywhere. Sensitive data (verification documents, payout details, credentials) is encrypted at rest.
- Validate every input on the server. Rate limit login, chat, uploads and other abuse-prone actions.
- Images live in cloud storage. Verification documents are private and only authorized staff can open them.
- Regular backups with a retention period. Test restores periodically.
- Never store card or wallet credentials. The payment gateway handles them.
- Orders, chats, payment records and payout records are visible only to their participants and authorized staff. The API does not use RLS; it enforces these access rules itself, with middleware and ownership checks in every query on user-owned data.

## 5. Notes for the schema step

- Treat each data store as a group of tables. Add join tables where one record has many items (for example order items, listing photos, chat messages).
- Keep an **order snapshot** (D9) so later changes to a listing do not change old orders.
- Record a payment **once** even if the gateway calls back twice.
- Keep **history** for corrected price entries (D15), order status changes (D9) and audit (D19).
- The buyer pays all transport cost. Nothing is deducted from the farmer for transport. HarvestX earnings come from commission only.
- One account per email (D1). A user can apply to become a Farmer or a Business Buyer (D2).
