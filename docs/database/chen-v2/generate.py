"""Generate the focused, editable Chen ERD and PostgreSQL schema."""

from pathlib import Path
import re
import xml.etree.ElementTree as ET

OUT = Path(__file__).resolve().parent

# A field is (name, PostgreSQL declaration). The diagram and SQL use this one list.
T = {
    "ROOM": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("room_no", "varchar(20) NOT NULL UNIQUE"),
        ("assigned_room_boy_id", "uuid REFERENCES staff_user(id)"),
        ("is_active", "boolean NOT NULL DEFAULT true"),
    ],
    "CUSTOMER": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("customer_type", "text NOT NULL CHECK (customer_type IN ('GUEST','WALK_IN','CORPORATE'))"),
        ("name", "varchar(120) NOT NULL"),
        ("mobile", "varchar(20)"),
        ("email", "varchar(160)"),
        ("notification_channel", "text CHECK (notification_channel IN ('WHATSAPP','EMAIL'))"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("is_active", "boolean NOT NULL DEFAULT true"),
    ],
    "CORPORATE_ACCOUNT": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("customer_id", "uuid NOT NULL UNIQUE REFERENCES customer(id)"),
        ("registered_email", "varchar(160) NOT NULL"),
        ("billing_cycle", "text NOT NULL CHECK (billing_cycle IN ('DAILY','MONTHLY'))"),
        ("credit_days", "integer NOT NULL DEFAULT 0 CHECK (credit_days >= 0)"),
        ("is_active", "boolean NOT NULL DEFAULT true"),
    ],
    "GUEST_STAY": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("room_id", "uuid NOT NULL REFERENCES room(id)"),
        ("customer_id", "uuid NOT NULL REFERENCES customer(id)"),
        ("access_code_hash", "varchar(255) NOT NULL"),
        ("checked_in_at", "timestamptz NOT NULL"),
        ("checked_out_at", "timestamptz"),
    ],
    "QR_CODE": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("qr_kind", "text NOT NULL CHECK (qr_kind IN ('ROOM','COUNTER'))"),
        ("room_id", "uuid REFERENCES room(id)"),
        ("token_hash", "varchar(255) NOT NULL UNIQUE"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("revoked_at", "timestamptz"),
        ("created_by_staff_id", "uuid NOT NULL REFERENCES staff_user(id)"),
    ],
    "STAFF_USER": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("username", "varchar(80) NOT NULL UNIQUE"),
        ("display_name", "varchar(120) NOT NULL"),
        ("password_hash", "varchar(255) NOT NULL"),
        ("role", "text NOT NULL CHECK (role IN ('ADMIN','ROOM_BOY','CASHIER','LAUNDRY_STAFF'))"),
        ("is_active", "boolean NOT NULL DEFAULT true"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ],
    "STAFF_PERMISSION_GRANT": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("staff_user_id", "uuid NOT NULL REFERENCES staff_user(id)"),
        ("permission_code", "text NOT NULL CHECK (permission_code IN ('EDIT_PRICES','APPLY_DISCOUNTS','CLOSE_DAY','ADJUST_INVOICES','APPROVE_HIGH_VALUE_ORDER','MANAGE_QR'))"),
        ("granted_by_staff_id", "uuid NOT NULL REFERENCES staff_user(id)"),
        ("granted_at", "timestamptz NOT NULL DEFAULT now()"),
        ("revoked_by_staff_id", "uuid REFERENCES staff_user(id)"),
        ("revoked_at", "timestamptz"),
    ],
    "AUDIT_EVENT": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("actor_staff_id", "uuid REFERENCES staff_user(id)"),
        ("entity_name", "varchar(60) NOT NULL"),
        ("entity_id", "uuid NOT NULL"),
        ("action", "varchar(80) NOT NULL"),
        ("details", "jsonb NOT NULL DEFAULT '{}'::jsonb"),
        ("occurred_at", "timestamptz NOT NULL DEFAULT now()"),
    ],
    "ITEM_TYPE": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("name", "varchar(100) NOT NULL UNIQUE"),
        ("handling_note", "varchar(300)"),
        ("is_active", "boolean NOT NULL DEFAULT true"),
    ],
    "SERVICE_TYPE": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("name", "varchar(80) NOT NULL UNIQUE"),
        ("is_active", "boolean NOT NULL DEFAULT true"),
    ],
    "SERVICE_TIER": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("name", "varchar(30) NOT NULL UNIQUE"),
        ("turnaround_hours", "integer NOT NULL CHECK (turnaround_hours > 0)"),
        ("surcharge_percent", "numeric(6,2) NOT NULL DEFAULT 0 CHECK (surcharge_percent >= 0)"),
        ("is_active", "boolean NOT NULL DEFAULT true"),
    ],
    "PRICE_RULE": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("customer_type", "text NOT NULL CHECK (customer_type IN ('GUEST','WALK_IN','CORPORATE'))"),
        ("corporate_account_id", "uuid REFERENCES corporate_account(id)"),
        ("item_type_id", "uuid NOT NULL REFERENCES item_type(id)"),
        ("service_type_id", "uuid NOT NULL REFERENCES service_type(id)"),
        ("unit_price_lkr", "numeric(12,2) NOT NULL CHECK (unit_price_lkr >= 0)"),
        ("effective_from", "timestamptz NOT NULL"),
        ("effective_until", "timestamptz"),
    ],
    "LAUNDRY_ORDER": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("order_ref", "varchar(30) NOT NULL UNIQUE"),
        ("customer_id", "uuid REFERENCES customer(id)"),
        ("guest_stay_id", "uuid REFERENCES guest_stay(id)"),
        ("qr_code_id", "uuid REFERENCES qr_code(id)"),
        ("service_tier_id", "uuid NOT NULL REFERENCES service_tier(id)"),
        ("submitted_by_staff_id", "uuid REFERENCES staff_user(id)"),
        ("intake_staff_id", "uuid REFERENCES staff_user(id)"),
        ("processing_staff_id", "uuid REFERENCES staff_user(id)"),
        ("source", "text NOT NULL CHECK (source IN ('QR','STAFF'))"),
        ("is_internal", "boolean NOT NULL DEFAULT false"),
        ("status", "text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','RECEIVED','PROCESSING','READY','DELIVERED','COLLECTED','CANCELLED'))"),
        ("tracking_token_hash", "varchar(255) NOT NULL UNIQUE"),
        ("tracking_expires_at", "timestamptz"),
        ("duplicate_override_by_staff_id", "uuid REFERENCES staff_user(id)"),
        ("duplicate_override_reason", "varchar(300)"),
        ("tier_surcharge_percent", "numeric(6,2) NOT NULL CHECK (tier_surcharge_percent >= 0)"),
        ("submitted_at", "timestamptz NOT NULL DEFAULT now()"),
        ("received_at", "timestamptz"),
        ("due_at", "timestamptz"),
        ("completed_at", "timestamptz"),
    ],
    "ORDER_ITEM": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("order_id", "uuid NOT NULL REFERENCES laundry_order(id)"),
        ("item_type_id", "uuid NOT NULL REFERENCES item_type(id)"),
        ("service_type_id", "uuid NOT NULL REFERENCES service_type(id)"),
        ("price_rule_id", "uuid REFERENCES price_rule(id)"),
        ("declared_qty", "integer NOT NULL CHECK (declared_qty > 0)"),
        ("verified_qty", "integer CHECK (verified_qty >= 0)"),
        ("unit_price_lkr", "numeric(12,2) NOT NULL CHECK (unit_price_lkr >= 0)"),
        ("is_free", "boolean NOT NULL DEFAULT false"),
        ("verified_by_staff_id", "uuid REFERENCES staff_user(id)"),
        ("verified_at", "timestamptz"),
        ("handoff_qty", "integer CHECK (handoff_qty >= 0)"),
        ("handoff_checked_by_staff_id", "uuid REFERENCES staff_user(id)"),
        ("handoff_checked_at", "timestamptz"),
    ],
    "ITEM_COUNT_CHANGE": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("order_item_id", "uuid NOT NULL REFERENCES order_item(id)"),
        ("old_qty", "integer NOT NULL CHECK (old_qty >= 0)"),
        ("new_qty", "integer NOT NULL CHECK (new_qty >= 0)"),
        ("reason", "varchar(300) NOT NULL"),
        ("changed_by_staff_id", "uuid NOT NULL REFERENCES staff_user(id)"),
        ("changed_at", "timestamptz NOT NULL DEFAULT now()"),
    ],
    "ITEM_ISSUE": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("order_item_id", "uuid NOT NULL REFERENCES order_item(id)"),
        ("issue_type", "text NOT NULL CHECK (issue_type IN ('DAMAGED','STAINED','MISSING','OTHER'))"),
        ("note", "varchar(500) NOT NULL"),
        ("photo_object_key", "varchar(500)"),
        ("reported_by_staff_id", "uuid NOT NULL REFERENCES staff_user(id)"),
        ("reported_at", "timestamptz NOT NULL DEFAULT now()"),
        ("resolution_note", "varchar(500)"),
        ("resolved_by_staff_id", "uuid REFERENCES staff_user(id)"),
        ("resolved_at", "timestamptz"),
    ],
    "ORDER_STATUS_EVENT": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("order_id", "uuid NOT NULL REFERENCES laundry_order(id)"),
        ("from_status", "varchar(20)"),
        ("to_status", "varchar(20) NOT NULL"),
        ("actor_type", "text NOT NULL CHECK (actor_type IN ('STAFF','CUSTOMER','SYSTEM'))"),
        ("changed_by_staff_id", "uuid REFERENCES staff_user(id)"),
        ("reason", "varchar(300)"),
        ("occurred_at", "timestamptz NOT NULL DEFAULT now()"),
    ],
    "TAX_RATE": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("percent", "numeric(6,2) NOT NULL CHECK (percent >= 0)"),
        ("effective_from", "timestamptz NOT NULL UNIQUE"),
        ("set_by_staff_id", "uuid NOT NULL REFERENCES staff_user(id)"),
    ],
    "SYSTEM_SETTING": [
        ("setting_key", "varchar(80) PRIMARY KEY"),
        ("setting_value", "varchar(200) NOT NULL"),
        ("updated_by_staff_id", "uuid NOT NULL REFERENCES staff_user(id)"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ],
    "COUPON": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("code", "varchar(40) NOT NULL UNIQUE"),
        ("discount_type", "text NOT NULL CHECK (discount_type IN ('FIXED','PERCENT'))"),
        ("discount_value", "numeric(12,2) NOT NULL CHECK (discount_value > 0)"),
        ("valid_from", "timestamptz NOT NULL"),
        ("valid_until", "timestamptz NOT NULL"),
        ("is_active", "boolean NOT NULL DEFAULT true"),
    ],
    "INVOICE": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("invoice_no", "varchar(30) NOT NULL UNIQUE"),
        ("customer_id", "uuid NOT NULL REFERENCES customer(id)"),
        ("guest_stay_id", "uuid REFERENCES guest_stay(id)"),
        ("tax_rate_id", "uuid NOT NULL REFERENCES tax_rate(id)"),
        ("tax_percent", "numeric(6,2) NOT NULL CHECK (tax_percent >= 0)"),
        ("invoice_type", "text NOT NULL CHECK (invoice_type IN ('GUEST','WALK_IN','CORPORATE'))"),
        ("period_start", "date"),
        ("period_end", "date"),
        ("subtotal_lkr", "numeric(12,2) NOT NULL CHECK (subtotal_lkr >= 0)"),
        ("tax_lkr", "numeric(12,2) NOT NULL CHECK (tax_lkr >= 0)"),
        ("total_lkr", "numeric(12,2) NOT NULL CHECK (total_lkr >= 0)"),
        ("status", "text NOT NULL CHECK (status IN ('ISSUED','PART_PAID','PAID','CANCELLED'))"),
        ("approved_by_staff_id", "uuid REFERENCES staff_user(id)"),
        ("approved_at", "timestamptz"),
        ("issued_at", "timestamptz NOT NULL DEFAULT now()"),
        ("due_at", "timestamptz"),
        ("access_token_hash", "varchar(255) UNIQUE"),
        ("access_expires_at", "timestamptz"),
    ],
    "INVOICE_LINE": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("invoice_id", "uuid NOT NULL REFERENCES invoice(id)"),
        ("order_id", "uuid NOT NULL REFERENCES laundry_order(id)"),
        ("order_item_id", "uuid REFERENCES order_item(id)"),
        ("line_type", "text NOT NULL CHECK (line_type IN ('ITEM','TIER_SURCHARGE'))"),
        ("description", "varchar(200) NOT NULL"),
        ("quantity", "integer NOT NULL CHECK (quantity > 0)"),
        ("unit_price_lkr", "numeric(12,2) NOT NULL CHECK (unit_price_lkr >= 0)"),
        ("source_amount_lkr", "numeric(12,2) NOT NULL CHECK (source_amount_lkr >= 0)"),
        ("amount_lkr", "numeric(12,2) NOT NULL CHECK (amount_lkr >= 0)"),
    ],
    "INVOICE_ADJUSTMENT": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("invoice_id", "uuid NOT NULL REFERENCES invoice(id)"),
        ("coupon_id", "uuid UNIQUE REFERENCES coupon(id)"),
        ("adjustment_type", "text NOT NULL CHECK (adjustment_type IN ('COUPON','MANUAL_DISCOUNT','PRICE_CHANGE','CANCELLATION'))"),
        ("signed_amount_lkr", "numeric(12,2) NOT NULL CHECK (signed_amount_lkr <> 0)"),
        ("reason", "varchar(300) NOT NULL"),
        ("authorized_by_staff_id", "uuid NOT NULL REFERENCES staff_user(id)"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ],
    "DAY_END_CLOSE": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("business_date", "date NOT NULL UNIQUE"),
        ("opening_float_lkr", "numeric(12,2) NOT NULL CHECK (opening_float_lkr >= 0)"),
        ("expected_cash_lkr", "numeric(12,2) NOT NULL CHECK (expected_cash_lkr >= 0)"),
        ("counted_cash_lkr", "numeric(12,2)"),
        ("status", "text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED'))"),
        ("approved_by_staff_id", "uuid REFERENCES staff_user(id)"),
        ("closed_at", "timestamptz"),
    ],
    "DAY_END_TASK": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("day_end_close_id", "uuid NOT NULL REFERENCES day_end_close(id)"),
        ("task_name", "varchar(120) NOT NULL"),
        ("is_complete", "boolean NOT NULL DEFAULT false"),
        ("completed_by_staff_id", "uuid REFERENCES staff_user(id)"),
        ("completed_at", "timestamptz"),
    ],
    "PAYMENT": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("invoice_id", "uuid NOT NULL REFERENCES invoice(id)"),
        ("day_end_close_id", "uuid REFERENCES day_end_close(id)"),
        ("received_by_staff_id", "uuid NOT NULL REFERENCES staff_user(id)"),
        ("method", "text NOT NULL CHECK (method IN ('CASH','CARD','BANK_TRANSFER','CITY_LEDGER'))"),
        ("status", "text NOT NULL CHECK (status IN ('SETTLED','OPEN'))"),
        ("amount_lkr", "numeric(12,2) NOT NULL CHECK (amount_lkr > 0)"),
        ("card_last4", "char(4)"),
        ("bank_reference", "varchar(100)"),
        ("business_date", "date NOT NULL"),
        ("recorded_at", "timestamptz NOT NULL DEFAULT now()"),
    ],
    "FOLIO_POSTING": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("invoice_id", "uuid NOT NULL UNIQUE REFERENCES invoice(id)"),
        ("guest_stay_id", "uuid NOT NULL REFERENCES guest_stay(id)"),
        ("method", "text NOT NULL CHECK (method IN ('MANUAL','API'))"),
        ("status", "text NOT NULL CHECK (status IN ('PENDING','POSTED','FAILED'))"),
        ("amount_lkr", "numeric(12,2) NOT NULL CHECK (amount_lkr >= 0)"),
        ("external_reference", "varchar(100)"),
        ("attempt_count", "integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0)"),
        ("last_error", "varchar(500)"),
        ("posted_by_staff_id", "uuid REFERENCES staff_user(id)"),
        ("posted_at", "timestamptz"),
    ],
    "NOTIFICATION": [
        ("id", "uuid PRIMARY KEY DEFAULT gen_random_uuid()"),
        ("order_id", "uuid REFERENCES laundry_order(id)"),
        ("invoice_id", "uuid REFERENCES invoice(id)"),
        ("event_name", "varchar(60) NOT NULL"),
        ("channel", "text NOT NULL CHECK (channel IN ('WHATSAPP','EMAIL','SMS','IN_APP'))"),
        ("recipient", "varchar(160) NOT NULL"),
        ("status", "text NOT NULL CHECK (status IN ('PENDING','SENT','RETRY','UNDELIVERED'))"),
        ("attempt_count", "integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0)"),
        ("last_error", "varchar(500)"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("sent_at", "timestamptz"),
    ],
}

CHECKS = {
    "CUSTOMER": ["CHECK (length(btrim(name)) > 0)", "CHECK (customer_type <> 'WALK_IN' OR (mobile IS NOT NULL AND length(btrim(mobile)) > 0))"],
    "GUEST_STAY": ["CHECK (checked_out_at IS NULL OR checked_out_at > checked_in_at)"],
    "QR_CODE": ["CHECK ((qr_kind = 'ROOM') = (room_id IS NOT NULL))", "CHECK (revoked_at IS NULL OR revoked_at >= created_at)"],
    "STAFF_PERMISSION_GRANT": ["CHECK ((revoked_at IS NULL) = (revoked_by_staff_id IS NULL))", "CHECK (revoked_at IS NULL OR revoked_at >= granted_at)"],
    "PRICE_RULE": ["CHECK (effective_until IS NULL OR effective_until > effective_from)", "CHECK (corporate_account_id IS NULL OR customer_type = 'CORPORATE')"],
    "LAUNDRY_ORDER": ["CHECK ((is_internal AND customer_id IS NULL AND guest_stay_id IS NULL AND qr_code_id IS NULL AND source = 'STAFF') OR (NOT is_internal AND customer_id IS NOT NULL))", "CHECK (source <> 'STAFF' OR submitted_by_staff_id IS NOT NULL)", "CHECK ((source = 'QR') = (qr_code_id IS NOT NULL))", "CHECK (received_at IS NULL OR due_at >= received_at)", "CHECK (status NOT IN ('RECEIVED','PROCESSING','READY','DELIVERED','COLLECTED') OR (received_at IS NOT NULL AND due_at IS NOT NULL))", "CHECK (status NOT IN ('DELIVERED','COLLECTED') OR completed_at IS NOT NULL)", "CHECK ((duplicate_override_by_staff_id IS NULL) = (duplicate_override_reason IS NULL))"],
    "ORDER_ITEM": ["CHECK ((verified_at IS NULL) = (verified_by_staff_id IS NULL))", "CHECK ((verified_qty IS NULL) = (verified_at IS NULL))", "CHECK ((handoff_checked_at IS NULL) = (handoff_checked_by_staff_id IS NULL))", "CHECK ((handoff_qty IS NULL) = (handoff_checked_at IS NULL))", "CHECK (NOT is_free OR unit_price_lkr = 0)"],
    "ORDER_STATUS_EVENT": ["CHECK ((actor_type = 'STAFF') = (changed_by_staff_id IS NOT NULL))"],
    "ITEM_COUNT_CHANGE": ["CHECK (old_qty <> new_qty)"],
    "ITEM_ISSUE": ["CHECK (length(trim(note)) > 0)", "CHECK (issue_type NOT IN ('DAMAGED','STAINED') OR (photo_object_key IS NOT NULL AND length(btrim(photo_object_key)) > 0))", "CHECK ((resolved_at IS NULL) = (resolved_by_staff_id IS NULL))", "CHECK (resolved_at IS NULL OR (resolution_note IS NOT NULL AND length(btrim(resolution_note)) > 0))"],
    "COUPON": ["CHECK (valid_until > valid_from)", "CHECK (discount_type <> 'PERCENT' OR discount_value <= 100)"],
    "INVOICE": ["CHECK ((invoice_type = 'GUEST') = (guest_stay_id IS NOT NULL))", "CHECK (period_end IS NULL OR period_start IS NOT NULL)", "CHECK (period_start IS NULL OR period_end IS NULL OR period_end >= period_start)", "CHECK ((approved_at IS NULL) = (approved_by_staff_id IS NULL))", "CHECK ((access_token_hash IS NULL) = (access_expires_at IS NULL))", "CHECK (total_lkr = subtotal_lkr + tax_lkr)"],
    "INVOICE_LINE": ["CHECK ((line_type = 'ITEM') = (order_item_id IS NOT NULL))", "CHECK (source_amount_lkr = quantity * unit_price_lkr)", "CHECK (amount_lkr <= source_amount_lkr)"],
    "INVOICE_ADJUSTMENT": ["CHECK ((adjustment_type = 'COUPON') = (coupon_id IS NOT NULL))", "CHECK (adjustment_type = 'PRICE_CHANGE' OR signed_amount_lkr < 0)"],
    "DAY_END_CLOSE": ["CHECK ((status = 'CLOSED') = (approved_by_staff_id IS NOT NULL AND closed_at IS NOT NULL))", "CHECK (status <> 'CLOSED' OR counted_cash_lkr IS NOT NULL)", "CHECK (counted_cash_lkr IS NULL OR counted_cash_lkr >= 0)"],
    "DAY_END_TASK": ["CHECK (is_complete = (completed_at IS NOT NULL AND completed_by_staff_id IS NOT NULL))"],
    "PAYMENT": ["CHECK ((method = 'CARD') = (card_last4 IS NOT NULL))", "CHECK (card_last4 IS NULL OR card_last4 ~ '^[0-9]{4}$')", "CHECK ((method = 'BANK_TRANSFER') = (bank_reference IS NOT NULL))", "CHECK (bank_reference IS NULL OR length(btrim(bank_reference)) > 0)", "CHECK ((method = 'CITY_LEDGER') = (status = 'OPEN'))"],
    "FOLIO_POSTING": ["CHECK ((status = 'POSTED') = (posted_at IS NOT NULL))"],
    "NOTIFICATION": ["CHECK ((order_id IS NOT NULL) <> (invoice_id IS NOT NULL))", "CHECK ((status = 'SENT') = (sent_at IS NOT NULL))", "CHECK (status <> 'UNDELIVERED' OR attempt_count >= 2)"],
}

# Each relation is a Chen diamond with cardinality next to each entity.
GROUPS = [
    ("1. Rooms, customers and intake", [
        ("STAFF_USER", "ASSIGNED TO", "ROOM", "1", "N"),
        ("ROOM", "HOSTS", "GUEST_STAY", "1", "N"),
        ("CUSTOMER", "OCCUPIES", "GUEST_STAY", "1", "N"),
        ("ROOM", "HAS CODE", "QR_CODE", "1", "N"),
        ("CUSTOMER", "HAS ACCOUNT", "CORPORATE_ACCOUNT", "1", "0..1"),
        ("GUEST_STAY", "PLACES", "LAUNDRY_ORDER", "1", "N"),
        ("CUSTOMER", "PLACES", "LAUNDRY_ORDER", "1", "N"),
        ("QR_CODE", "SUBMITS", "LAUNDRY_ORDER", "1", "N"),
    ]),
    ("2. Catalog, pricing and items", [
        ("ITEM_TYPE", "PRICED BY", "PRICE_RULE", "1", "N"),
        ("SERVICE_TYPE", "PRICED BY", "PRICE_RULE", "1", "N"),
        ("CORPORATE_ACCOUNT", "HAS RATE", "PRICE_RULE", "1", "N"),
        ("SERVICE_TIER", "SELECTED FOR", "LAUNDRY_ORDER", "1", "N"),
        ("LAUNDRY_ORDER", "CONTAINS", "ORDER_ITEM", "1", "N"),
        ("ITEM_TYPE", "CLASSIFIES", "ORDER_ITEM", "1", "N"),
        ("SERVICE_TYPE", "APPLIED TO", "ORDER_ITEM", "1", "N"),
        ("PRICE_RULE", "SNAPSHOTTED IN", "ORDER_ITEM", "1", "N"),
    ]),
    ("3. Verification and processing", [
        ("ORDER_ITEM", "HAS CORRECTION", "ITEM_COUNT_CHANGE", "1", "N"),
        ("ORDER_ITEM", "HAS ISSUE", "ITEM_ISSUE", "1", "N"),
        ("LAUNDRY_ORDER", "HAS STATUS", "ORDER_STATUS_EVENT", "1", "N"),
        ("STAFF_USER", "VERIFIES", "ORDER_ITEM", "1", "N"),
        ("STAFF_USER", "RECEIVES", "LAUNDRY_ORDER", "1", "N"),
        ("STAFF_USER", "PROCESSES", "LAUNDRY_ORDER", "1", "N"),
        ("STAFF_USER", "CHANGES", "ORDER_STATUS_EVENT", "1", "N"),
    ]),
    ("4. Billing and settlement", [
        ("CUSTOMER", "BILLED BY", "INVOICE", "1", "N"),
        ("TAX_RATE", "APPLIED TO", "INVOICE", "1", "N"),
        ("INVOICE", "CONTAINS", "INVOICE_LINE", "1", "N"),
        ("LAUNDRY_ORDER", "BILLED ON", "INVOICE_LINE", "1", "N"),
        ("INVOICE", "AMENDED BY", "INVOICE_ADJUSTMENT", "1", "N"),
        ("COUPON", "USED IN", "INVOICE_ADJUSTMENT", "1", "0..1"),
        ("INVOICE", "SETTLED BY", "PAYMENT", "1", "N"),
        ("INVOICE", "POSTED TO FOLIO", "FOLIO_POSTING", "1", "0..1"),
    ]),
    ("5. Staff, notices and day-end", [
        ("STAFF_USER", "GRANTED", "STAFF_PERMISSION_GRANT", "1", "N"),
        ("STAFF_USER", "RECORDED IN", "AUDIT_EVENT", "1", "N"),
        ("STAFF_USER", "CONFIGURES", "SYSTEM_SETTING", "1", "N"),
        ("LAUNDRY_ORDER", "TRIGGERS", "NOTIFICATION", "1", "N"),
        ("INVOICE", "TRIGGERS", "NOTIFICATION", "1", "N"),
        ("DAY_END_CLOSE", "CHECKS", "DAY_END_TASK", "1", "N"),
        ("DAY_END_CLOSE", "RECONCILES", "PAYMENT", "1", "N"),
    ]),
]

def sql():
    parts = ["-- Laundry Management System - focused PostgreSQL schema", "-- Generated from generate.py. Apply to a fresh PostgreSQL database.", ""]
    # Topologically sort inline foreign keys so CREATE TABLE works in one pass.
    pending = set(T)
    ordered = []
    while pending:
        ready = sorted(n for n in pending if all(ref.upper() not in pending for _, decl in T[n] for ref in re.findall(r"REFERENCES (\w+)\(", decl)))
        if not ready:
            raise ValueError("Cyclic foreign-key dependency")
        ordered.extend(ready)
        pending.difference_update(ready)
    for name in ordered:
        cols = [f"    {key} {decl}" for key, decl in T[name]]
        cols += [f"    {check}" for check in CHECKS.get(name, [])]
        parts.append(f"CREATE TABLE {name.lower()} (\n" + ",\n".join(cols) + "\n);\n")
    parts.extend([
        "-- Composite keys keep dependent rows attached to the correct parent.",
        "ALTER TABLE guest_stay ADD CONSTRAINT guest_stay_id_customer_unique UNIQUE (id, customer_id);",
        "ALTER TABLE order_item ADD CONSTRAINT order_item_id_order_unique UNIQUE (id, order_id);",
        "ALTER TABLE invoice ADD CONSTRAINT invoice_id_stay_unique UNIQUE (id, guest_stay_id);",
        "ALTER TABLE laundry_order ADD CONSTRAINT order_stay_customer_fk FOREIGN KEY (guest_stay_id, customer_id) REFERENCES guest_stay(id, customer_id);",
        "ALTER TABLE invoice ADD CONSTRAINT invoice_stay_customer_fk FOREIGN KEY (guest_stay_id, customer_id) REFERENCES guest_stay(id, customer_id);",
        "ALTER TABLE invoice_line ADD CONSTRAINT invoice_line_item_order_fk FOREIGN KEY (order_item_id, order_id) REFERENCES order_item(id, order_id);",
        "ALTER TABLE folio_posting ADD CONSTRAINT folio_invoice_stay_fk FOREIGN KEY (invoice_id, guest_stay_id) REFERENCES invoice(id, guest_stay_id);",
        "",
        "CREATE UNIQUE INDEX one_active_stay_per_room ON guest_stay(room_id) WHERE checked_out_at IS NULL;",
        "CREATE UNIQUE INDEX one_active_room_qr ON qr_code(room_id) WHERE qr_kind = 'ROOM' AND revoked_at IS NULL;",
        "CREATE UNIQUE INDEX one_active_counter_qr ON qr_code(qr_kind) WHERE qr_kind = 'COUNTER' AND revoked_at IS NULL;",
        "CREATE UNIQUE INDEX one_walk_in_mobile ON customer(lower(mobile)) WHERE customer_type = 'WALK_IN';",
        "CREATE UNIQUE INDEX one_corporate_email ON corporate_account(lower(registered_email));",
        "CREATE UNIQUE INDEX one_active_staff_grant ON staff_permission_grant(staff_user_id, permission_code) WHERE revoked_at IS NULL;",
        "CREATE UNIQUE INDEX one_unresolved_guest_request ON laundry_order(guest_stay_id) WHERE guest_stay_id IS NOT NULL AND status IN ('REQUESTED','RECEIVED','PROCESSING','READY') AND duplicate_override_by_staff_id IS NULL;",
        "CREATE INDEX order_queue ON laundry_order(status, due_at, processing_staff_id);",
        "CREATE INDEX intake_queue ON laundry_order(status, submitted_at, intake_staff_id);",
        "CREATE INDEX order_by_stay ON laundry_order(guest_stay_id);",
        "CREATE INDEX order_item_by_order ON order_item(order_id);",
        "CREATE INDEX order_event_timeline ON order_status_event(order_id, occurred_at);",
        "CREATE INDEX price_rule_lookup ON price_rule(customer_type, corporate_account_id, item_type_id, service_type_id, effective_from DESC);",
        "CREATE INDEX invoice_by_customer ON invoice(customer_id, issued_at);",
        "CREATE INDEX invoice_line_by_invoice ON invoice_line(invoice_id);",
        "CREATE INDEX invoice_line_by_order ON invoice_line(order_id);",
        "CREATE INDEX payment_by_invoice ON payment(invoice_id, recorded_at);",
        "CREATE INDEX item_issue_by_item ON item_issue(order_item_id);",
        "CREATE INDEX day_end_task_by_close ON day_end_task(day_end_close_id);",
        "CREATE INDEX notification_retry ON notification(status, created_at);",
        "CREATE INDEX notification_by_order ON notification(order_id) WHERE order_id IS NOT NULL;",
        "CREATE INDEX notification_by_invoice ON notification(invoice_id) WHERE invoice_id IS NOT NULL;",
        "CREATE INDEX audit_by_entity ON audit_event(entity_name, entity_id, occurred_at);",
        """CREATE FUNCTION reject_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'History rows are append-only: %', TG_TABLE_NAME;
END;
$$;""",
        *[f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();" for table in ("audit_event", "item_count_change", "order_status_event", "invoice_adjustment", "invoice_line")],
        """CREATE FUNCTION protect_issued_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Issued invoices cannot be deleted';
    END IF;
    IF (NEW.invoice_no, NEW.customer_id, NEW.guest_stay_id, NEW.tax_rate_id,
        NEW.tax_percent, NEW.invoice_type, NEW.period_start, NEW.period_end,
        NEW.subtotal_lkr, NEW.tax_lkr, NEW.total_lkr, NEW.approved_by_staff_id,
        NEW.approved_at, NEW.issued_at, NEW.due_at)
       IS DISTINCT FROM
       (OLD.invoice_no, OLD.customer_id, OLD.guest_stay_id, OLD.tax_rate_id,
        OLD.tax_percent, OLD.invoice_type, OLD.period_start, OLD.period_end,
        OLD.subtotal_lkr, OLD.tax_lkr, OLD.total_lkr, OLD.approved_by_staff_id,
        OLD.approved_at, OLD.issued_at, OLD.due_at) THEN
        RAISE EXCEPTION 'Issued invoice financial details are immutable';
    END IF;
    RETURN NEW;
END;
$$;""",
        "CREATE TRIGGER invoice_immutable BEFORE UPDATE OR DELETE ON invoice FOR EACH ROW EXECUTE FUNCTION protect_issued_invoice();",
        "",
    ])
    (OUT / "schema.sql").write_text("\n".join(parts), encoding="utf-8")

def cell(parent, id, value, style, x, y, w, h):
    c = ET.SubElement(parent, "mxCell", {"id": id, "value": value, "style": style, "vertex": "1", "parent": "1"})
    ET.SubElement(c, "mxGeometry", {"x": str(x), "y": str(y), "width": str(w), "height": str(h), "as": "geometry"})

def edge(parent, id, source, target):
    c = ET.SubElement(parent, "mxCell", {"id": id, "value": "", "style": "html=1;endArrow=none;startArrow=none;strokeColor=#475467;strokeWidth=1.5;", "edge": "1", "parent": "1", "source": source, "target": target})
    ET.SubElement(c, "mxGeometry", {"relative": "1", "as": "geometry"})

RECT = "rounded=0;whiteSpace=wrap;html=1;align=center;verticalAlign=middle;fontSize=17;fontStyle=1;fillColor=#F0F9FF;strokeColor=#175CD3;strokeWidth=2;"
DIAMOND = "rhombus;whiteSpace=wrap;html=1;align=center;verticalAlign=middle;fontSize=15;fontStyle=1;fillColor=#FFF7ED;strokeColor=#C2410C;strokeWidth=2;"
OVAL = "ellipse;whiteSpace=wrap;html=1;align=center;verticalAlign=middle;fontSize=15;fillColor=#FFFFFF;strokeColor=#475467;strokeWidth=1.4;"
TEXT = "text;html=1;align=left;verticalAlign=middle;fontSize=16;fontColor=#101828;"

def page(name, width, height):
    d = ET.Element("diagram", {"id": re.sub(r"\W+", "-", name.lower()), "name": name})
    m = ET.SubElement(d, "mxGraphModel", {"grid": "0", "page": "1", "pageScale": "1", "pageWidth": str(width), "pageHeight": str(height)})
    root = ET.SubElement(m, "root")
    ET.SubElement(root, "mxCell", {"id": "0"})
    ET.SubElement(root, "mxCell", {"id": "1", "parent": "0"})
    return d, root

def overview(title, relationships):
    height = 135 + len(relationships) * 105
    d, root = page(title, 1130, height)
    cell(root, "title", title, TEXT + "fontSize=23;fontStyle=1;", 35, 15, 1050, 45)
    cell(root, "legend", "Chen: rectangle = entity, diamond = relationship; 1 / N / 0..1 = cardinality. Repeated entity names mean the same entity.", TEXT, 35, 65, 1060, 35)
    for i, (a, verb, b, ac, bc) in enumerate(relationships):
        y = 135 + i * 105
        x1, xd, x2 = 35, 450, 840
        aid, rid, bid = f"a{i}", f"r{i}", f"b{i}"
        cell(root, aid, a.replace("_", " "), RECT, x1, y, 245, 58)
        cell(root, rid, verb, DIAMOND, xd, y - 8, 175, 76)
        cell(root, bid, b.replace("_", " "), RECT, x2, y, 245, 58)
        edge(root, f"e{i}a", aid, rid)
        edge(root, f"e{i}b", rid, bid)
        cell(root, f"c{i}a", ac, TEXT + "align=center;fontStyle=1;", 295, y + 13, 45, 30)
        cell(root, f"c{i}b", bc, TEXT + "align=center;fontStyle=1;", 755, y + 13, 55, 30)
    return d

def field_page(name, fields):
    height = 160 + len(fields) * 54
    d, root = page(name + " - all fields", 1080, height)
    cell(root, "title", name.replace("_", " ") + " - all fields", TEXT + "fontSize=23;fontStyle=1;", 30, 15, 1000, 45)
    cell(root, "legend", "Underlined = primary key; (FK) = foreign key; each oval is one field.", TEXT, 30, 62, 1000, 32)
    mid = 130 + (len(fields) - 1) * 27
    cell(root, "entity", name.replace("_", " "), RECT, 40, mid, 250, 62)
    for i, (key, declaration) in enumerate(fields):
        flag = " (FK)" if "REFERENCES" in declaration else ""
        label = f"<u>{key}</u>" if "PRIMARY KEY" in declaration else key
        label = label + flag + " : " + declaration.split()[0]
        aid = f"attr{i}"
        cell(root, aid, label, OVAL, 530, 125 + i * 54, 490, 42)
        edge(root, f"link{i}", "entity", aid)
    return d

def diagram():
    mx = ET.Element("mxfile", {"host": "app.diagrams.net", "agent": "Codex", "type": "device"})
    for title, relationships in GROUPS:
        mx.append(overview(title, relationships))
    for name, fields in T.items():
        mx.append(field_page(name, fields))
    ET.indent(mx, space="  ")
    (OUT / "laundry-chen-erd.drawio").write_bytes(ET.tostring(mx, encoding="utf-8", xml_declaration=True))

def one_page_diagram():
    """A single large Chen canvas containing every relation and every attribute."""
    order = [
        "ROOM", "GUEST_STAY", "CUSTOMER", "CORPORATE_ACCOUNT",
        "QR_CODE", "STAFF_USER", "STAFF_PERMISSION_GRANT", "AUDIT_EVENT",
        "ITEM_TYPE", "SERVICE_TYPE", "SERVICE_TIER", "PRICE_RULE",
        "LAUNDRY_ORDER", "ORDER_ITEM", "ITEM_COUNT_CHANGE", "ITEM_ISSUE",
        "ORDER_STATUS_EVENT", "TAX_RATE", "SYSTEM_SETTING", "COUPON",
        "INVOICE", "INVOICE_LINE", "INVOICE_ADJUSTMENT", "PAYMENT",
        "FOLIO_POSTING", "NOTIFICATION", "DAY_END_CLOSE", "DAY_END_TASK",
    ]
    assert set(order) == set(T) and len(order) == len(T)
    doc = ET.Element("mxfile", {"host": "app.diagrams.net", "agent": "Codex", "type": "device"})
    d, root = page("Full Chen ERD - one page", 5000, 7480)
    doc.append(d)
    cell(root, "title", "LAUNDRY MANAGEMENT SYSTEM - FULL CHEN ER DIAGRAM", TEXT + "fontSize=30;fontStyle=1;", 30, 18, 4900, 52)
    cell(root, "subtitle", "One zoomable page | 28 entities | 38 relationships | all fields | repeated entity names in the relationship area refer to the same entity below", TEXT, 30, 78, 4900, 35)
    cell(root, "relationship_heading", "RELATIONSHIPS - rectangles = entities; diamonds = relationships; 1 / N / 0..1 = cardinality", TEXT + "fontSize=22;fontStyle=1;", 30, 122, 4900, 40)
    for gi, (title, relationships) in enumerate(GROUPS):
        gx = 30 + gi * 995
        cell(root, f"group_{gi}", title, TEXT + "fontSize=20;fontStyle=1;", gx, 175, 950, 42)
        for ri, (a, verb, b, ac, bc) in enumerate(relationships):
            y = 240 + ri * 116
            aid, rid, bid = f"g{gi}a{ri}", f"g{gi}r{ri}", f"g{gi}b{ri}"
            cell(root, aid, a.replace("_", " "), RECT, gx, y, 245, 56)
            cell(root, rid, verb, DIAMOND, gx + 375, y - 8, 180, 72)
            cell(root, bid, b.replace("_", " "), RECT, gx + 705, y, 245, 56)
            edge(root, f"g{gi}e{ri}a", aid, rid)
            edge(root, f"g{gi}e{ri}b", rid, bid)
            cell(root, f"g{gi}c{ri}a", ac, TEXT + "align=center;fontStyle=1;fillColor=#FFFFFF;", gx + 285, y + 12, 48, 30)
            cell(root, f"g{gi}c{ri}b", bc, TEXT + "align=center;fontStyle=1;fillColor=#FFFFFF;", gx + 625, y + 12, 60, 30)
    cell(root, "fields_heading", "ALL ENTITY FIELDS - each field is an oval joined to its entity; underlined = primary key; (FK) = foreign key", TEXT + "fontSize=22;fontStyle=1;", 30, 1215, 4900, 45)
    for index, name in enumerate(order):
        col, row = index % 4, index // 4
        x, y = 35 + col * 1235, 1310 + row * 865
        attrs = T[name]
        eid = f"entity_{index}"
        cell(root, eid, name.replace("_", " "), RECT, x, y + 345, 300, 62)
        for i, (key, declaration) in enumerate(attrs):
            label = f"<u>{key}</u>" if "PRIMARY KEY" in declaration else key
            if "REFERENCES" in declaration:
                label += " (FK)"
            label += " : " + declaration.split()[0]
            aid = f"entity_{index}_attr_{i}"
            cell(root, aid, label, OVAL, x + 430, y + 55 + i * 34, 755, 29)
            edge(root, f"entity_{index}_edge_{i}", eid, aid)
    ET.indent(doc, space="  ")
    (OUT / "laundry-chen-one-page.drawio").write_bytes(ET.tostring(doc, encoding="utf-8", xml_declaration=True))

def dictionary():
    lines = ["# Laundry Management System - field dictionary", "", "This is the complete field list for the focused Chen ERD and PostgreSQL schema. PK and FK markers are shown on the ERD field pages.", ""]
    for name, fields in T.items():
        lines.extend([f"## {name}", "", "| Field | PostgreSQL declaration |", "|---|---|"])
        lines.extend(f"| `{key}` | `{decl.replace('|', chr(124))}` |" for key, decl in fields)
        lines.append("")
    (OUT / "field-dictionary.md").write_text("\n".join(lines), encoding="utf-8")

if __name__ == "__main__":
    sql()
    diagram()
    one_page_diagram()
    dictionary()
    print(f"Generated {len(T)} entities and {sum(len(r) for _, r in GROUPS)} Chen relationships")
