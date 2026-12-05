-- =============================================================================
-- HarvestX PostgreSQL schema: seed data (file 3 of 3)
-- -----------------------------------------------------------------------------
--   Run after schema.sql and schema_extras.sql, once, on an empty database.
--   Runs in one transaction.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Seed data: districts, units, starter crops.
-- -----------------------------------------------------------------------------
INSERT INTO districts (id, name_bn, name_en, division_name_en) VALUES
  -- Barishal
  ( 1, 'বরগুনা',          'Barguna',          'Barishal'),
  ( 2, 'বরিশাল',          'Barishal',         'Barishal'),
  ( 3, 'ভোলা',            'Bhola',            'Barishal'),
  ( 4, 'ঝালকাঠি',         'Jhalokati',        'Barishal'),
  ( 5, 'পটুয়াখালী',        'Patuakhali',       'Barishal'),
  ( 6, 'পিরোজপুর',        'Pirojpur',         'Barishal'),
  -- Chattogram
  ( 7, 'বান্দরবান',        'Bandarban',        'Chattogram'),
  ( 8, 'ব্রাহ্মণবাড়িয়া',    'Brahmanbaria',     'Chattogram'),
  ( 9, 'চাঁদপুর',          'Chandpur',         'Chattogram'),
  (10, 'চট্টগ্রাম',         'Chattogram',       'Chattogram'),
  (11, 'কুমিল্লা',          'Cumilla',          'Chattogram'),
  (12, 'কক্সবাজার',        'Cox''s Bazar',     'Chattogram'),
  (13, 'ফেনী',            'Feni',             'Chattogram'),
  (14, 'খাগড়াছড়ি',        'Khagrachhari',     'Chattogram'),
  (15, 'লক্ষ্মীপুর',        'Lakshmipur',       'Chattogram'),
  (16, 'নোয়াখালী',         'Noakhali',         'Chattogram'),
  (17, 'রাঙ্গামাটি',        'Rangamati',        'Chattogram'),
  -- Dhaka
  (18, 'ঢাকা',            'Dhaka',            'Dhaka'),
  (19, 'ফরিদপুর',         'Faridpur',         'Dhaka'),
  (20, 'গাজীপুর',          'Gazipur',          'Dhaka'),
  (21, 'গোপালগঞ্জ',        'Gopalganj',        'Dhaka'),
  (22, 'কিশোরগঞ্জ',        'Kishoreganj',      'Dhaka'),
  (23, 'মাদারীপুর',        'Madaripur',        'Dhaka'),
  (24, 'মানিকগঞ্জ',        'Manikganj',        'Dhaka'),
  (25, 'মুন্সীগঞ্জ',         'Munshiganj',       'Dhaka'),
  (26, 'নারায়ণগঞ্জ',       'Narayanganj',      'Dhaka'),
  (27, 'নরসিংদী',         'Narsingdi',        'Dhaka'),
  (28, 'রাজবাড়ী',         'Rajbari',          'Dhaka'),
  (29, 'শরীয়তপুর',        'Shariatpur',       'Dhaka'),
  (30, 'টাঙ্গাইল',         'Tangail',          'Dhaka'),
  -- Khulna
  (31, 'বাগেরহাট',         'Bagerhat',         'Khulna'),
  (32, 'চুয়াডাঙ্গা',        'Chuadanga',        'Khulna'),
  (33, 'যশোর',            'Jashore',          'Khulna'),
  (34, 'ঝিনাইদহ',         'Jhenaidah',        'Khulna'),
  (35, 'খুলনা',            'Khulna',           'Khulna'),
  (36, 'কুষ্টিয়া',          'Kushtia',          'Khulna'),
  (37, 'মাগুরা',           'Magura',           'Khulna'),
  (38, 'মেহেরপুর',         'Meherpur',         'Khulna'),
  (39, 'নড়াইল',           'Narail',           'Khulna'),
  (40, 'সাতক্ষীরা',         'Satkhira',         'Khulna'),
  -- Mymensingh
  (41, 'জামালপুর',         'Jamalpur',         'Mymensingh'),
  (42, 'ময়মনসিংহ',        'Mymensingh',       'Mymensingh'),
  (43, 'নেত্রকোনা',         'Netrokona',        'Mymensingh'),
  (44, 'শেরপুর',           'Sherpur',          'Mymensingh'),
  -- Rajshahi
  (45, 'বগুড়া',            'Bogura',           'Rajshahi'),
  (46, 'চাঁপাইনবাবগঞ্জ',    'Chapainawabganj',  'Rajshahi'),
  (47, 'জয়পুরহাট',         'Joypurhat',        'Rajshahi'),
  (48, 'নওগাঁ',            'Naogaon',          'Rajshahi'),
  (49, 'নাটোর',           'Natore',           'Rajshahi'),
  (50, 'পাবনা',            'Pabna',            'Rajshahi'),
  (51, 'রাজশাহী',          'Rajshahi',         'Rajshahi'),
  (52, 'সিরাজগঞ্জ',         'Sirajganj',        'Rajshahi'),
  -- Rangpur
  (53, 'দিনাজপুর',         'Dinajpur',         'Rangpur'),
  (54, 'গাইবান্ধা',         'Gaibandha',        'Rangpur'),
  (55, 'কুড়িগ্রাম',         'Kurigram',         'Rangpur'),
  (56, 'লালমনিরহাট',      'Lalmonirhat',      'Rangpur'),
  (57, 'নীলফামারী',        'Nilphamari',       'Rangpur'),
  (58, 'পঞ্চগড়',           'Panchagarh',       'Rangpur'),
  (59, 'রংপুর',            'Rangpur',          'Rangpur'),
  (60, 'ঠাকুরগাঁও',         'Thakurgaon',       'Rangpur'),
  -- Sylhet
  (61, 'হবিগঞ্জ',          'Habiganj',         'Sylhet'),
  (62, 'মৌলভীবাজার',      'Moulvibazar',      'Sylhet'),
  (63, 'সুনামগঞ্জ',         'Sunamganj',        'Sylhet'),
  (64, 'সিলেট',           'Sylhet',           'Sylhet');

-- Upazilas (about 495 rows) are not inlined here. Load them from the
-- official BBS / Local Government Division list in a separate seed file,
-- keyed by the district ids above.
INSERT INTO units (code, name_bn, name_en, kg_equivalent) VALUES
  ('kg',      'কেজি',      'Kilogram',     1.0000),
  ('g',       'গ্রাম',      'Gram',         0.0010),
  ('maund',   'মণ',        'Maund',       37.3242),   -- 40 seer
  ('quintal', 'কুইন্টাল',   'Quintal',    100.0000),
  ('ton',     'মেট্রিক টন', 'Metric ton', 1000.0000);

INSERT INTO crops (name_bn, name_en) VALUES
  ('ধান',          'Paddy'),
  ('চাল',          'Rice'),
  ('গম',           'Wheat'),
  ('ভুট্টা',         'Maize'),
  ('আলু',          'Potato'),
  ('পেঁয়াজ',        'Onion'),
  ('রসুন',         'Garlic'),
  ('আদা',          'Ginger'),
  ('কাঁচা মরিচ',     'Green chili'),
  ('টমেটো',        'Tomato'),
  ('বেগুন',         'Brinjal'),
  ('ফুলকপি',        'Cauliflower'),
  ('বাঁধাকপি',       'Cabbage'),
  ('মিষ্টি কুমড়া',    'Pumpkin'),
  ('শসা',          'Cucumber'),
  ('মসুর ডাল',      'Lentil'),
  ('সরিষা',         'Mustard'),
  ('পাট',          'Jute'),
  ('আম',          'Mango'),
  ('কলা',          'Banana');

-- -----------------------------------------------------------------------------
-- Default settings (version 1). These values are PLACEHOLDERS to confirm
-- with the business before go-live. Rates are fractions (0.05 = 5%);
-- *_pct keys are percentages.
-- -----------------------------------------------------------------------------
INSERT INTO business_settings (key, value, version, reason) VALUES
  -- Fees (platform charge model is open decision §9.5: flat or percent)
  ('platform_charge',                    '{"mode": "flat", "amount": 0}',                    1, 'initial seed'),
  ('commission_rate',                    '0.05',                                             1, 'initial seed'),
  -- Order periods
  ('acceptance_period_hours',            '24',                                               1, 'initial seed'),
  ('change_confirm_period_hours',        '24',                                               1, 'initial seed'),
  ('payment_period_hours',               '24',                                               1, 'initial seed'),
  -- Aggregation
  ('aggregation_deadline_hours',         '72',                                               1, 'initial seed'),
  ('aggregation_wait_hours',             '48',                                               1, 'initial seed'),
  -- Delivery and inspection
  ('inspection_period_hours',            '24',                                               1, 'initial seed'),
  ('quantity_tolerance_pct',             '5',                                                1, 'initial seed'),
  ('max_failed_delivery_attempts',       '2',                                                1, 'initial seed'),
  -- Prices
  ('price_freshness_days',               '7',                                                1, 'initial seed'),
  -- Uploads
  ('image_max_bytes',                    '5242880',                                          1, 'initial seed'),
  ('image_max_count',                    '6',                                                1, 'initial seed'),
  ('image_allowed_types',                '["image/jpeg", "image/png", "image/webp"]',        1, 'initial seed'),
  -- Savings view (FR-42d). harvestx_commission_pct null = use commission_rate.
  ('savings.default_sample_kg',          '100',                                              1, 'initial seed'),
  ('savings.min_listings',               '3',                                                1, 'initial seed'),
  ('savings.weight_deduction_pct',       '5',                                                1, 'initial seed'),
  ('savings.traditional_commission_pct', '10',                                               1, 'initial seed'),
  ('savings.traditional_transport_per_kg','3',                                               1, 'initial seed'),
  ('savings.harvestx_commission_pct',    'null',                                             1, 'initial seed');

-- policy_documents are not seeded: their texts must come from the business.

COMMIT;
