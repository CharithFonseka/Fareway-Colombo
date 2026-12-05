# Laundry Management System - focused database design

This is the build design for the Fairway Colombo laundry system. The [implementation blueprint](../implementation-blueprint.md) maps the main and subordinate entities to the end-to-end transactions. It uses one PostgreSQL database. The [one-page Chen ERD](laundry-chen-one-page.drawio) shows all 28 entities, 38 relationships, and all fields. Rectangles are entities, diamonds are relationships, and ovals are fields; primary keys are underlined. The [schema.sql](schema.sql) and [field-dictionary.md](field-dictionary.md) come from the same source, [generate.py](generate.py).

Open the `.drawio` file in diagrams.net with **File > Open From > Device** and zoom in to read individual fields.

## Scope

- Guest, walk-in, corporate, and internal hotel laundry use the same order workflow. Internal orders are staff-entered and never invoiced.
- `ROOM` and `GUEST_STAY` are separate: a room can have many historical stays but only one active stay. Every guest order belongs to a specific stay, so a later occupant cannot see it.
- Hotel staff maintain the active-stay list until a hotel API is available. The hotel provides guest contact details. Folio posting stores manual or API outcomes.
- Each order item has one service type. One physical item can have separate lines for different services. Prices and the selected tier surcharge are copied to the order at submission; verified quantities determine the final charge.
- Detergent, packaging, and other consumable inventory are outside the SRS scope and have no tables.
- Customer-facing access uses opaque token hashes. Customers do not get password accounts; only staff do.

## How the model covers the SRS

| SRS area | Main entities |
|---|---|
| Room QR, active guest validation, counter QR, and customer identity (FR01-FR24) | `ROOM`, `GUEST_STAY`, `CUSTOMER`, `CORPORATE_ACCOUNT`, `QR_CODE`, `LAUNDRY_ORDER` |
| Physical checks, corrections, issues, and processing (FR25-FR34) | `ORDER_ITEM`, `ITEM_COUNT_CHANGE`, `ITEM_ISSUE`, `ORDER_STATUS_EVENT` |
| Catalog, tiers, and frozen prices (FR35-FR40) | `ITEM_TYPE`, `SERVICE_TYPE`, `SERVICE_TIER`, `PRICE_RULE`, `ORDER_ITEM`, `LAUNDRY_ORDER` |
| Bills, discounts, settlement, folio, and day-end (FR41-FR50) | `INVOICE`, `INVOICE_LINE`, `INVOICE_ADJUSTMENT`, `COUPON`, `PAYMENT`, `FOLIO_POSTING`, `TAX_RATE`, `DAY_END_CLOSE`, `DAY_END_TASK`, `SYSTEM_SETTING` |
| Notifications, reports, access, and audit (FR51-FR65) | `NOTIFICATION`, `STAFF_USER`, `STAFF_PERMISSION_GRANT`, `AUDIT_EVENT` plus queries over the dated business records |

## Business rules to enforce in the API transaction

The SQL includes keys, simple checks, and important unique indexes. Rules involving several rows or tables need transactional application checks:

1. A non-internal order has exactly one valid customer. A guest order must reference an active `GUEST_STAY` belonging to that guest customer; walk-in customers require a normalized unique mobile; corporate orders require an active Admin-provisioned `CORPORATE_ACCOUNT`. Internal orders have no customer, QR, invoice, or payment.
2. A room QR can submit only for the room's active stay; the counter QR is for walk-in and corporate orders. Staff entry requires a signed-in staff user. A guest's stay access code is checked in addition to the room QR before order history or cancellation is shown. `ROOM.assigned_room_boy_id` identifies the default guest intake contact; `LAUNDRY_ORDER.intake_staff_id` records the room boy or on-duty cashier responsible for the particular request. `processing_staff_id` is a separate laundry assignment. A duplicate guest request needs an authorized override and logged reason.
3. QR orders start as `REQUESTED`. Before `RECEIVED`, every line must be physically verified. Every count correction creates `ITEM_COUNT_CHANGE`; damaged/stained issues require a photo and note; missing issues require a note and resolution before `READY`. Follow `REQUESTED -> RECEIVED -> PROCESSING -> READY -> DELIVERED/COLLECTED`; cancellation is only from `REQUESTED`. The due time starts at receipt. Processing changes require the assigned processing staff member; receiving and handoff require the responsible room boy or cashier. Before final handoff, record the final count on each line.
4. Price lookup must choose one rule effective at submission by customer type, corporate account if applicable, item, and service. Prevent overlapping effective periods for the same scope. Save `ORDER_ITEM.unit_price_lkr` and `LAUNDRY_ORDER.tier_surcharge_percent` once; never recalculate old orders from current catalog values. Invoice tax rate and amount are also snapshots at billing.
5. An invoice line names its source order, and an item line names its source item. `source_amount_lkr` is the full charge and `amount_lkr` is the allocation to this invoice. Normally they match. For an approved split, the allocations across invoices must sum exactly to the source charge and no source charge may be billed twice. Only orders belonging to the invoice customer may be consolidated, except an explicitly approved split. Internal orders must not produce invoice lines.
6. `INVOICE.total_lkr` is the original issued amount. Coupon discounts, manual discounts, cancellations, and later price changes are signed `INVOICE_ADJUSTMENT` entries; invoice balance is original total plus these entries minus payment allocations. Manual discounts require a reason and permission. A coupon may be used once. A high-value invoice requires an authorized approval using the threshold in `SYSTEM_SETTING`.
7. Cash, card, and bank transfer are settled receipts. `CITY_LEDGER` transfers the invoice amount to an open receivable; it reduces the invoice balance but is excluded from cash receipts. Its later collection is tracked in the hotel's ledger, outside this laundry database. Card payments require only the last four digits; bank transfers require a reference. Folio charges need a posting record with status and reference. Corporate invoice cycle and due date follow the client's agreement.
8. Notification rows keep the destination, trigger, attempt count, and last error. An undelivered status requires at least two attempts. Reports use data no later than the latest completed `DAY_END_CLOSE`; closing requires all tasks, cash reconciliation, and an authorized staff approval. No transaction may be backdated to a closed business date.
9. Admin provisions staff and corporate accounts. Staff role controls ordinary actions; an active `STAFF_PERMISSION_GRANT` is additionally required for sensitive actions. `AUDIT_EVENT`, count changes, status events, adjustments, and issued financial records are append-only through the application and database privileges.

## Configuration needed before live billing

The SRS does not supply the actual item catalog, price lists, tier surcharge values, tax rate, high-value approval threshold, notification provider, or hotel API details. Enter those values before enabling billing or notifications. The schema does not invent rates. The exact tax treatment of discounts and the approved invoice-split policy should be confirmed with the hotel; their monetary results are recorded as fixed invoice/adjustment values.

## SQL notes

Apply `schema.sql` to a fresh PostgreSQL database. It creates the 28 tables, composite foreign keys for stay/customer and item/order consistency, checks, partial unique indexes, and append-only history triggers. API transactions must enforce the multi-row rules above. Give the application role no `UPDATE` or `DELETE` rights on append-only event and adjustment tables after deployment. Preserve order, invoice, payment, and audit history for at least the SRS retention period.
