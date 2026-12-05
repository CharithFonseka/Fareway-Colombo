# Laundry Management System: full database blueprint

This is the build specification for **one PostgreSQL database** for the Celsius IT / Fairway Colombo laundry system. It follows SRS Version 2 (FR01–FR65 and BR01–BR48), including the optional invoice split and consolidated bill. The [SQL schema](chen-v2/schema.sql) creates the tables, keys, checks, indexes, and history protections. The [field dictionary](chen-v2/field-dictionary.md) lists **every column and PostgreSQL type**. The [editable ERD](chen-v2/laundry-chen-one-page.drawio) shows all entities and relationships.

## Entity map: main tables and subentities

The 28 tables below are the complete proposed relational model. A subentity stores detail or history belonging to its parent. `1:N` means one parent can have many child rows; a nullable foreign key means the relationship applies only to a relevant channel or stage.

| Area | Table | Role and parent relationship |
|---|---|---|
| Identity | `customer` | Main identity record for a guest, walk-in, or corporate client; no customer password. Walk-in mobile is unique after normalization. |
| Identity | `room` | Main hotel room record, with optional assigned room boy. |
| Identity | `guest_stay` | Subentity of `room` and guest `customer`. One room has many historical stays but at most one active stay. Guest orders point to this stay, not the room number alone. |
| Identity | `corporate_account` | One-to-one subentity of a corporate `customer`; registered email, billing cycle, and credit days. Admin provisions it. |
| Access | `qr_code` | Room or counter QR token hash. Room QR belongs to a `room`; revoked codes remain for history. |
| Access | `staff_user` | Authenticated room boy, cashier, laundry staff member, or Admin. |
| Access | `staff_permission_grant` | 1:N history of explicit sensitive-action permissions for `staff_user`. |
| Access | `audit_event` | Append-only history of actor, action, entity, details, and time. |
| Catalog | `item_type` | Laundry item catalog and handling note. |
| Catalog | `service_type` | Wash/fold, pressing, dry cleaning, special treatment, etc. |
| Catalog | `service_tier` | Normal, Express, or Fast turnaround and configured surcharge. |
| Catalog | `price_rule` | Versioned item/service rate by customer type and optional corporate account. |
| Order | `laundry_order` | Main request; customer/stay/QR references where applicable, staff assignments, tier, source, status, and timestamps. `is_internal` marks non-billable hotel linen/uniforms. |
| Order | `order_item` | 1:N subentity of `laundry_order`; item type, service, declared and verified quantities, frozen unit price, final handoff count. |
| Order | `item_count_change` | 1:N append-only correction log for an `order_item`, with old/new count, reason, staff, and time. |
| Order | `item_issue` | 1:N issue record for an `order_item`; damage/stain/missing note, protected photo key, and resolution. |
| Order | `order_status_event` | 1:N append-only transition history for `laundry_order`. |
| Billing | `tax_rate` | Admin-set, effective-dated rate; invoice keeps its tax snapshot. |
| Billing | `coupon` | Validity and discount rule; usage is linked to one adjustment. |
| Billing | `invoice` | Bill-to customer, optional guest stay, period, totals, approval, due date, and secure-view token hash. |
| Billing | `invoice_line` | 1:N immutable item or tier charge on `invoice`, linked to its source order/item. Allocated amount supports an approved split; lines from multiple orders support consolidation. |
| Billing | `invoice_adjustment` | 1:N append-only coupon, manual discount, cancellation, or price-change adjustment against the original invoice. |
| Billing | `payment` | 1:N cash/card/bank receipt or open city-ledger transfer for an invoice, with business date. Multiple methods can settle one invoice. |
| Billing | `folio_posting` | Optional one-to-one guest invoice posting, manual or hotel API, with outcome and reference. |
| Day-end | `day_end_close` | One record per business date, float, expected/count cash, approval, and lock state. |
| Day-end | `day_end_task` | 1:N checklist items under a `day_end_close`. |
| Messaging | `notification` | Order or invoice notification destination, channel, trigger, retry count, delivery state, and error. |
| Configuration | `system_setting` | Admin-controlled values such as the high-value approval threshold and default notification channel. |

## Relationship and lifecycle rules

1. **Guest:** `room 1:N guest_stay`; `customer 1:N guest_stay`; `guest_stay 1:N laundry_order`. A guest order's `customer_id` must match its stay. A room QR is valid only for its active room/stay. Only one unresolved guest request per stay is allowed without an Admin override.
2. **Walk-in:** find or create `customer` by normalized mobile. A counter QR order stays `REQUESTED` until the customer brings the physical items. No login account or scheduled slot is needed.
3. **Corporate:** `customer 1:0..1 corporate_account`; the registered email must match an active Admin-provisioned account. Corporate pricing uses that account's `price_rule` rows. Corporate invoices cover the agreed daily/monthly period and due date.
4. **Internal hotel laundry:** `laundry_order.is_internal = true`, entered by staff, has no customer/QR and creates no invoice or payment. Its items and processing history use the same order tables.
5. **Order detail:** `laundry_order 1:N order_item`; each item line chooses exactly one service type and inherits the order tier. The same physical item may use separate lines for separate services. `order_item 1:N item_count_change` and `order_item 1:N item_issue` preserve intake evidence.
6. **Billing:** `invoice 1:N invoice_line`, `invoice 1:N invoice_adjustment`, and `invoice 1:N payment`. An `invoice_line` always identifies its source order; an item line also identifies its source item. A guest invoice may have one `folio_posting`. Multiple orders can appear on one invoice for the same customer. A split allocates source charges across two invoices, with authorized reconciliation to the original amount.
7. **Day-end:** `day_end_close 1:N day_end_task`; `payment.business_date` links receipts to the business date. Closure requires completed tasks, reconciled cash, and authorized approval. Reports use the latest completed close as their cutoff.

## Transactions the API must implement

The SQL rejects malformed individual rows and enforces important unique relationships. Rules that compare several rows must be checked **in one database transaction**, locking the relevant order, invoice, customer, or business date rows as needed:

| Operation | Required checks and writes |
|---|---|
| Submit order | Validate active QR kind and stay/account; prevent guest duplicate; select the price rule effective at submission; save frozen item prices and tier surcharge; create `REQUESTED` order, items, initial status event, and staff alert. |
| Verify intake | Lock order; compare each declared line to physical count; write a count-change row for each correction and issue note/photo where required; set each `verified_qty`; only then set `RECEIVED`, `received_at`, and `due_at`. |
| Process and hand off | Only assigned staff can advance `RECEIVED → PROCESSING → READY → DELIVERED/COLLECTED`; write a status event and notification for each trigger. Hold `READY` for unresolved required issues and final handoff for mismatched counts. |
| Generate bill | Use verified quantities and frozen unit prices; apply tier surcharge and current tax snapshot; check high-value approval; exclude free and internal items. Make the bill available promptly at `READY`; finalize after required handoff according to the SRS workflow. |
| Consolidate or split | Consolidation requires one bill-to customer. A split needs approval; source-line allocations across the resulting invoices must equal the source charge exactly, with no duplicate billing. Record the decision in `audit_event`. |
| Adjust or settle | Never edit issued line amounts. Add a signed authorized adjustment; validate unused coupon and manual reason. Record each payment method separately and recompute balance. A city-ledger transfer stays distinguishable from settled cash. |
| Close day | Lock the business date; verify all checklist tasks, expected/count cash, and approver permission; mark `CLOSED` atomically; reject later backdated writes to that date. |
| Change prices | Insert a new effective `price_rule`; prevent overlapping periods for the same customer/account, item, and service scope in a serialized transaction. Existing order price snapshots do not change. |

Use exact decimal arithmetic in LKR. The SRS does not set the tax amount, actual item rates, tier surcharges, approval threshold, rounding policy, or hotel API contract; configure these before live billing rather than hard-coding guesses. Item photos belong in restricted object storage; PostgreSQL stores their keys. Raw QR, tracking, and invoice-access tokens must never be stored—only hashes.

## Build sequence and current application state

1. Create a **fresh PostgreSQL database** and apply [schema.sql](chen-v2/schema.sql) as one migration using `psql -v ON_ERROR_STOP=1 -f schema.sql`. It creates 28 tables and does not seed fictional rates or customers.
2. Configure staff Admin access, rooms, QR codes, service types, tiers, item types, price rules, tax rate, and system settings. Import or maintain active guest stays before accepting guest orders.
3. Implement the transactions above, then the notification worker and reporting queries. Reports do not require a separate report table for the SRS standard set.
4. Map the API ORM to this schema. The current [Prisma prototype](../../apps/api/prisma/schema.prisma) contains only four early models and uses different table names; it is **not** the full schema. Do not apply this SQL beside those prototype tables in the same database without a migration plan, or duplicate `room`/`rooms` and `guest_stay`/`guest_stays` tables will result.

The [focused-design notes](chen-v2/README.md) explain remaining API rules and configuration decisions. The 28-table design is the build target.
