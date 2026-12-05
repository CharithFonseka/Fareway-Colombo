# Laundry Management System - field dictionary

This is the complete field list for the focused Chen ERD and PostgreSQL schema. PK and FK markers are shown on the ERD field pages.

## ROOM

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `room_no` | `varchar(20) NOT NULL UNIQUE` |
| `assigned_room_boy_id` | `uuid REFERENCES staff_user(id)` |
| `is_active` | `boolean NOT NULL DEFAULT true` |

## CUSTOMER

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `customer_type` | `text NOT NULL CHECK (customer_type IN ('GUEST','WALK_IN','CORPORATE'))` |
| `name` | `varchar(120) NOT NULL` |
| `mobile` | `varchar(20)` |
| `email` | `varchar(160)` |
| `notification_channel` | `text CHECK (notification_channel IN ('WHATSAPP','EMAIL'))` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` |
| `is_active` | `boolean NOT NULL DEFAULT true` |

## CORPORATE_ACCOUNT

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `customer_id` | `uuid NOT NULL UNIQUE REFERENCES customer(id)` |
| `registered_email` | `varchar(160) NOT NULL` |
| `billing_cycle` | `text NOT NULL CHECK (billing_cycle IN ('DAILY','MONTHLY'))` |
| `credit_days` | `integer NOT NULL DEFAULT 0 CHECK (credit_days >= 0)` |
| `is_active` | `boolean NOT NULL DEFAULT true` |

## GUEST_STAY

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `room_id` | `uuid NOT NULL REFERENCES room(id)` |
| `customer_id` | `uuid NOT NULL REFERENCES customer(id)` |
| `access_code_hash` | `varchar(255) NOT NULL` |
| `checked_in_at` | `timestamptz NOT NULL` |
| `checked_out_at` | `timestamptz` |

## QR_CODE

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `qr_kind` | `text NOT NULL CHECK (qr_kind IN ('ROOM','COUNTER'))` |
| `room_id` | `uuid REFERENCES room(id)` |
| `token_hash` | `varchar(255) NOT NULL UNIQUE` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` |
| `revoked_at` | `timestamptz` |
| `created_by_staff_id` | `uuid NOT NULL REFERENCES staff_user(id)` |

## STAFF_USER

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `username` | `varchar(80) NOT NULL UNIQUE` |
| `display_name` | `varchar(120) NOT NULL` |
| `password_hash` | `varchar(255) NOT NULL` |
| `role` | `text NOT NULL CHECK (role IN ('ADMIN','ROOM_BOY','CASHIER','LAUNDRY_STAFF'))` |
| `is_active` | `boolean NOT NULL DEFAULT true` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` |

## STAFF_PERMISSION_GRANT

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `staff_user_id` | `uuid NOT NULL REFERENCES staff_user(id)` |
| `permission_code` | `text NOT NULL CHECK (permission_code IN ('EDIT_PRICES','APPLY_DISCOUNTS','CLOSE_DAY','ADJUST_INVOICES','APPROVE_HIGH_VALUE_ORDER','MANAGE_QR'))` |
| `granted_by_staff_id` | `uuid NOT NULL REFERENCES staff_user(id)` |
| `granted_at` | `timestamptz NOT NULL DEFAULT now()` |
| `revoked_by_staff_id` | `uuid REFERENCES staff_user(id)` |
| `revoked_at` | `timestamptz` |

## AUDIT_EVENT

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `actor_staff_id` | `uuid REFERENCES staff_user(id)` |
| `entity_name` | `varchar(60) NOT NULL` |
| `entity_id` | `uuid NOT NULL` |
| `action` | `varchar(80) NOT NULL` |
| `details` | `jsonb NOT NULL DEFAULT '{}'::jsonb` |
| `occurred_at` | `timestamptz NOT NULL DEFAULT now()` |

## ITEM_TYPE

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `name` | `varchar(100) NOT NULL UNIQUE` |
| `handling_note` | `varchar(300)` |
| `is_active` | `boolean NOT NULL DEFAULT true` |

## SERVICE_TYPE

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `name` | `varchar(80) NOT NULL UNIQUE` |
| `is_active` | `boolean NOT NULL DEFAULT true` |

## SERVICE_TIER

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `name` | `varchar(30) NOT NULL UNIQUE` |
| `turnaround_hours` | `integer NOT NULL CHECK (turnaround_hours > 0)` |
| `surcharge_percent` | `numeric(6,2) NOT NULL DEFAULT 0 CHECK (surcharge_percent >= 0)` |
| `is_active` | `boolean NOT NULL DEFAULT true` |

## PRICE_RULE

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `customer_type` | `text NOT NULL CHECK (customer_type IN ('GUEST','WALK_IN','CORPORATE'))` |
| `corporate_account_id` | `uuid REFERENCES corporate_account(id)` |
| `item_type_id` | `uuid NOT NULL REFERENCES item_type(id)` |
| `service_type_id` | `uuid NOT NULL REFERENCES service_type(id)` |
| `unit_price_lkr` | `numeric(12,2) NOT NULL CHECK (unit_price_lkr >= 0)` |
| `effective_from` | `timestamptz NOT NULL` |
| `effective_until` | `timestamptz` |

## LAUNDRY_ORDER

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `order_ref` | `varchar(30) NOT NULL UNIQUE` |
| `customer_id` | `uuid REFERENCES customer(id)` |
| `guest_stay_id` | `uuid REFERENCES guest_stay(id)` |
| `qr_code_id` | `uuid REFERENCES qr_code(id)` |
| `service_tier_id` | `uuid NOT NULL REFERENCES service_tier(id)` |
| `submitted_by_staff_id` | `uuid REFERENCES staff_user(id)` |
| `intake_staff_id` | `uuid REFERENCES staff_user(id)` |
| `processing_staff_id` | `uuid REFERENCES staff_user(id)` |
| `source` | `text NOT NULL CHECK (source IN ('QR','STAFF'))` |
| `is_internal` | `boolean NOT NULL DEFAULT false` |
| `status` | `text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','RECEIVED','PROCESSING','READY','DELIVERED','COLLECTED','CANCELLED'))` |
| `tracking_token_hash` | `varchar(255) NOT NULL UNIQUE` |
| `tracking_expires_at` | `timestamptz` |
| `duplicate_override_by_staff_id` | `uuid REFERENCES staff_user(id)` |
| `duplicate_override_reason` | `varchar(300)` |
| `tier_surcharge_percent` | `numeric(6,2) NOT NULL CHECK (tier_surcharge_percent >= 0)` |
| `submitted_at` | `timestamptz NOT NULL DEFAULT now()` |
| `received_at` | `timestamptz` |
| `due_at` | `timestamptz` |
| `completed_at` | `timestamptz` |

## ORDER_ITEM

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `order_id` | `uuid NOT NULL REFERENCES laundry_order(id)` |
| `item_type_id` | `uuid NOT NULL REFERENCES item_type(id)` |
| `service_type_id` | `uuid NOT NULL REFERENCES service_type(id)` |
| `price_rule_id` | `uuid REFERENCES price_rule(id)` |
| `declared_qty` | `integer NOT NULL CHECK (declared_qty > 0)` |
| `verified_qty` | `integer CHECK (verified_qty >= 0)` |
| `unit_price_lkr` | `numeric(12,2) NOT NULL CHECK (unit_price_lkr >= 0)` |
| `is_free` | `boolean NOT NULL DEFAULT false` |
| `verified_by_staff_id` | `uuid REFERENCES staff_user(id)` |
| `verified_at` | `timestamptz` |
| `handoff_qty` | `integer CHECK (handoff_qty >= 0)` |
| `handoff_checked_by_staff_id` | `uuid REFERENCES staff_user(id)` |
| `handoff_checked_at` | `timestamptz` |

## ITEM_COUNT_CHANGE

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `order_item_id` | `uuid NOT NULL REFERENCES order_item(id)` |
| `old_qty` | `integer NOT NULL CHECK (old_qty >= 0)` |
| `new_qty` | `integer NOT NULL CHECK (new_qty >= 0)` |
| `reason` | `varchar(300) NOT NULL` |
| `changed_by_staff_id` | `uuid NOT NULL REFERENCES staff_user(id)` |
| `changed_at` | `timestamptz NOT NULL DEFAULT now()` |

## ITEM_ISSUE

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `order_item_id` | `uuid NOT NULL REFERENCES order_item(id)` |
| `issue_type` | `text NOT NULL CHECK (issue_type IN ('DAMAGED','STAINED','MISSING','OTHER'))` |
| `note` | `varchar(500) NOT NULL` |
| `photo_object_key` | `varchar(500)` |
| `reported_by_staff_id` | `uuid NOT NULL REFERENCES staff_user(id)` |
| `reported_at` | `timestamptz NOT NULL DEFAULT now()` |
| `resolution_note` | `varchar(500)` |
| `resolved_by_staff_id` | `uuid REFERENCES staff_user(id)` |
| `resolved_at` | `timestamptz` |

## ORDER_STATUS_EVENT

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `order_id` | `uuid NOT NULL REFERENCES laundry_order(id)` |
| `from_status` | `varchar(20)` |
| `to_status` | `varchar(20) NOT NULL` |
| `actor_type` | `text NOT NULL CHECK (actor_type IN ('STAFF','CUSTOMER','SYSTEM'))` |
| `changed_by_staff_id` | `uuid REFERENCES staff_user(id)` |
| `reason` | `varchar(300)` |
| `occurred_at` | `timestamptz NOT NULL DEFAULT now()` |

## TAX_RATE

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `percent` | `numeric(6,2) NOT NULL CHECK (percent >= 0)` |
| `effective_from` | `timestamptz NOT NULL UNIQUE` |
| `set_by_staff_id` | `uuid NOT NULL REFERENCES staff_user(id)` |

## SYSTEM_SETTING

| Field | PostgreSQL declaration |
|---|---|
| `setting_key` | `varchar(80) PRIMARY KEY` |
| `setting_value` | `varchar(200) NOT NULL` |
| `updated_by_staff_id` | `uuid NOT NULL REFERENCES staff_user(id)` |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` |

## COUPON

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `code` | `varchar(40) NOT NULL UNIQUE` |
| `discount_type` | `text NOT NULL CHECK (discount_type IN ('FIXED','PERCENT'))` |
| `discount_value` | `numeric(12,2) NOT NULL CHECK (discount_value > 0)` |
| `valid_from` | `timestamptz NOT NULL` |
| `valid_until` | `timestamptz NOT NULL` |
| `is_active` | `boolean NOT NULL DEFAULT true` |

## INVOICE

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `invoice_no` | `varchar(30) NOT NULL UNIQUE` |
| `customer_id` | `uuid NOT NULL REFERENCES customer(id)` |
| `guest_stay_id` | `uuid REFERENCES guest_stay(id)` |
| `tax_rate_id` | `uuid NOT NULL REFERENCES tax_rate(id)` |
| `tax_percent` | `numeric(6,2) NOT NULL CHECK (tax_percent >= 0)` |
| `invoice_type` | `text NOT NULL CHECK (invoice_type IN ('GUEST','WALK_IN','CORPORATE'))` |
| `period_start` | `date` |
| `period_end` | `date` |
| `subtotal_lkr` | `numeric(12,2) NOT NULL CHECK (subtotal_lkr >= 0)` |
| `tax_lkr` | `numeric(12,2) NOT NULL CHECK (tax_lkr >= 0)` |
| `total_lkr` | `numeric(12,2) NOT NULL CHECK (total_lkr >= 0)` |
| `status` | `text NOT NULL CHECK (status IN ('ISSUED','PART_PAID','PAID','CANCELLED'))` |
| `approved_by_staff_id` | `uuid REFERENCES staff_user(id)` |
| `approved_at` | `timestamptz` |
| `issued_at` | `timestamptz NOT NULL DEFAULT now()` |
| `due_at` | `timestamptz` |
| `access_token_hash` | `varchar(255) UNIQUE` |
| `access_expires_at` | `timestamptz` |

## INVOICE_LINE

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `invoice_id` | `uuid NOT NULL REFERENCES invoice(id)` |
| `order_id` | `uuid NOT NULL REFERENCES laundry_order(id)` |
| `order_item_id` | `uuid REFERENCES order_item(id)` |
| `line_type` | `text NOT NULL CHECK (line_type IN ('ITEM','TIER_SURCHARGE'))` |
| `description` | `varchar(200) NOT NULL` |
| `quantity` | `integer NOT NULL CHECK (quantity > 0)` |
| `unit_price_lkr` | `numeric(12,2) NOT NULL CHECK (unit_price_lkr >= 0)` |
| `source_amount_lkr` | `numeric(12,2) NOT NULL CHECK (source_amount_lkr >= 0)` |
| `amount_lkr` | `numeric(12,2) NOT NULL CHECK (amount_lkr >= 0)` |

## INVOICE_ADJUSTMENT

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `invoice_id` | `uuid NOT NULL REFERENCES invoice(id)` |
| `coupon_id` | `uuid UNIQUE REFERENCES coupon(id)` |
| `adjustment_type` | `text NOT NULL CHECK (adjustment_type IN ('COUPON','MANUAL_DISCOUNT','PRICE_CHANGE','CANCELLATION'))` |
| `signed_amount_lkr` | `numeric(12,2) NOT NULL CHECK (signed_amount_lkr <> 0)` |
| `reason` | `varchar(300) NOT NULL` |
| `authorized_by_staff_id` | `uuid NOT NULL REFERENCES staff_user(id)` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` |

## DAY_END_CLOSE

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `business_date` | `date NOT NULL UNIQUE` |
| `opening_float_lkr` | `numeric(12,2) NOT NULL CHECK (opening_float_lkr >= 0)` |
| `expected_cash_lkr` | `numeric(12,2) NOT NULL CHECK (expected_cash_lkr >= 0)` |
| `counted_cash_lkr` | `numeric(12,2)` |
| `status` | `text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED'))` |
| `approved_by_staff_id` | `uuid REFERENCES staff_user(id)` |
| `closed_at` | `timestamptz` |

## DAY_END_TASK

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `day_end_close_id` | `uuid NOT NULL REFERENCES day_end_close(id)` |
| `task_name` | `varchar(120) NOT NULL` |
| `is_complete` | `boolean NOT NULL DEFAULT false` |
| `completed_by_staff_id` | `uuid REFERENCES staff_user(id)` |
| `completed_at` | `timestamptz` |

## PAYMENT

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `invoice_id` | `uuid NOT NULL REFERENCES invoice(id)` |
| `day_end_close_id` | `uuid REFERENCES day_end_close(id)` |
| `received_by_staff_id` | `uuid NOT NULL REFERENCES staff_user(id)` |
| `method` | `text NOT NULL CHECK (method IN ('CASH','CARD','BANK_TRANSFER','CITY_LEDGER'))` |
| `status` | `text NOT NULL CHECK (status IN ('SETTLED','OPEN'))` |
| `amount_lkr` | `numeric(12,2) NOT NULL CHECK (amount_lkr > 0)` |
| `card_last4` | `char(4)` |
| `bank_reference` | `varchar(100)` |
| `business_date` | `date NOT NULL` |
| `recorded_at` | `timestamptz NOT NULL DEFAULT now()` |

## FOLIO_POSTING

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `invoice_id` | `uuid NOT NULL UNIQUE REFERENCES invoice(id)` |
| `guest_stay_id` | `uuid NOT NULL REFERENCES guest_stay(id)` |
| `method` | `text NOT NULL CHECK (method IN ('MANUAL','API'))` |
| `status` | `text NOT NULL CHECK (status IN ('PENDING','POSTED','FAILED'))` |
| `amount_lkr` | `numeric(12,2) NOT NULL CHECK (amount_lkr >= 0)` |
| `external_reference` | `varchar(100)` |
| `attempt_count` | `integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0)` |
| `last_error` | `varchar(500)` |
| `posted_by_staff_id` | `uuid REFERENCES staff_user(id)` |
| `posted_at` | `timestamptz` |

## NOTIFICATION

| Field | PostgreSQL declaration |
|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` |
| `order_id` | `uuid REFERENCES laundry_order(id)` |
| `invoice_id` | `uuid REFERENCES invoice(id)` |
| `event_name` | `varchar(60) NOT NULL` |
| `channel` | `text NOT NULL CHECK (channel IN ('WHATSAPP','EMAIL','SMS','IN_APP'))` |
| `recipient` | `varchar(160) NOT NULL` |
| `status` | `text NOT NULL CHECK (status IN ('PENDING','SENT','RETRY','UNDELIVERED'))` |
| `attempt_count` | `integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0)` |
| `last_error` | `varchar(500)` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` |
| `sent_at` | `timestamptz` |
