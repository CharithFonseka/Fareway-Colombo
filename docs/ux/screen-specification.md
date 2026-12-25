# Fareway Colombo Laundry Management System — UX and screen specification

**Version 1.0 | 20 December 2026 | Proposed for product and client review**

This document defines the screens, information, user actions, journeys, validation, error states and design acceptance criteria for the Fairway Colombo laundry operation. Its purpose is to establish an agreed UX before creating the Figma design system, wireframes or production screens.

It covers all 65 functional requirements (FR01–FR65), all 21 non-functional requirements (NFR01–NFR21), and the 48 business rules in the SRS. The traceability tables preserve the original MoSCoW priorities, including the optional requirements. Coverage here means a proposed interaction or an engineering acceptance criterion exists for every requirement. Implementation and release compliance must be verified against those criteria.

### Review by role

| Review area | Screen references | Jump to section |
|---|---|---|
| Shared login, session, notifications, verification | S01–S04, V01 | [Shared screens](#4-shared-screens-and-cross-role-behavior) |
| Guest, walk-in and corporate ordering | Q01–Q04 | [Customer-facing screens](#5-customer-facing-screens-mobile-browser) |
| Hotel guest | G01–G02 | [Hotel guest](#51-hotel-guest) |
| Walk-in customer | W01 | [Walk-in customer](#52-walk-in-customer) |
| Corporate client | K01–K02 | [Corporate client](#53-corporate-client) |
| Room boy | R01–R04 | [Android staff application](#6-room-boy--android-staff-application) |
| Cashier | C01–C11 | [Counter workspace](#7-cashier--counter-webtablet-workspace) |
| Laundry staff | L01–L04 | [Processing workspace](#8-laundry-processing-staff--webtablet-workspace) |
| Admin | A01–A18 | [Management workspace](#9-admin--management-web-workspace) |
| Design review | All screens | [Pain points](#2-user-needs-and-pain-points), [Figma handoff](#11-figma-handoff-requirements-ux-only), [dependencies](#12-implementation-dependencies-and-product-decisions-to-confirm), [FR coverage](#13-functional-requirements-traceability-all-65), [NFR coverage](#14-non-functional-requirements-traceability-all-21), [business rules](#15-business-rule-coverage-all-48) |

## 1. Sources and design boundaries

- **Primary source** — Celsius IT – Laundry Management System SRS, Version 2. Problem and objectives, pp. 6–9; stakeholder needs, pp. 10–11; As-Is and To-Be journeys, pp. 15–23; requirements, pp. 24–29; business rules, pp. 30–33; user stories and acceptance criteria, pp. 33–41; use cases, pp. 58–63. The SRS names the property “Fairway Colombo”; Fareway is the current project name. Confirm public-facing brand spelling before visual design.
- [Accepted architecture decisions](../architecture/decisions.md) — active guest stays, password-free customer access, staff responsibilities, pricing snapshots, folio handling, corporate cycles and internal laundry.
- [Authoritative 28-table database blueprint](../database/implementation-blueprint.md), [SQL](../database/chen-v2/schema.sql) and [field dictionary](../database/chen-v2/field-dictionary.md) — data ownership, state transitions, financial records and permissions.
- [Current API source](../../apps/api/src) — feasibility check against the existing backend. The dependencies in Section 12 identify where the API needs additional support for the proposed UX.

### Product boundaries

One property and one laundry facility, with three paying customer channels and a non-billable internal hotel laundry attribute. Public ordering opens in the customer's phone browser after a QR scan. Room boys use the Android staff app; Admin, cashiers and processing staff primarily use the staff web application, with responsive tablet layouts. Staff authenticate. Customers identify themselves without creating password accounts.

All money is LKR. The product records payment methods and references, with no live card gateway. There is no branch selector, delivery address/home courier scheduling, time-slot booking, consumables inventory, customer registration, or dedicated customer app. Revenue trend and usage-pattern analytics dashboards are future enhancements under the SRS scope (p. 8); the proposed Admin home focuses on operational exceptions, actionable counts and links to standard reports.

## 2. User needs and pain points

The pain points below are grounded in the SRS problem statement, stakeholder table, process analysis and elicitation evidence. The proposed interactions and measurable UX targets are design hypotheses to validate with representative users during wireframe testing.

| User role | Problem or job to be done | UX response | How to validate |
|---|---|---|---|
| Hotel guest | Calls or paper slips take effort; uncertain collection time, pricing and status; previous occupant's history must remain private. | Scan room QR, see validated room, choose items/tier, review estimate, receive confirmation, track only the current stay using its code, cancel a pending request. | A first-time guest completes an order without coaching, explains when timing starts and finds their own status. A previous stay's code cannot reveal new stay data. |
| Walk-in customer | Queuing, repeating contact details, uncertainty about readiness, no reliable receipt or way to follow up. | Counter QR advance notice, clear bring-items instruction, mobile-based identification, tracking link, final collection/payment summary. | A returning customer is matched to one record; they understand that submission is not physical intake or a booking. |
| Corporate customer | Recurring bulk laundry, inconsistent contract rates and invoices, no consolidated account history. | Registered company email identification, quantity-friendly item editor, contract billing instructions, secure email invoice/history view. | Client submits a bulk order and locates the correct period invoice without login or exposure of another client's data. |
| Room boy | Phone interruptions, handwritten counts, unclear oldest request, carrying items while using a mobile device. | Oldest-first actionable queue, thumb-friendly collection flow, verified-count comparison, camera evidence, final delivery checklist. | Room boy completes intake in at most four screen transitions, finds the next assigned task immediately, and safely handles a missing item. |
| Cashier | Re-entering QR orders, long queues, uncertain customer identity, counting discrepancies and manual payment reconciliation. | Search by reference/mobile/company, open existing order, reuse item list, verify once, calculate server-side, record payment/reference and print receipt. | Cashier finds a QR order without retyping, completes a valid payment, and cannot submit a mismatched split or missing card reference. |
| Laundry staff | Unclear assignment, deadlines, processing instructions, and responsibility for damaged items. | Assigned work queue sorted by urgency, item/service/handling notes, single next-stage action, issue resolution guard, handoff to receiving staff. | Staff identify the next job, explain its deadline and cannot skip stages or complete an unresolved issue. |
| Admin | Informal pricing, poor visibility, missing approvals, disputed bills, untraceable actions and credit balances. | Operational exception dashboard, effective-dated price configuration, staff/QR/account administration, approvals, reconciliation, read-only audit and cutoff-aware reports. | Admin can resolve an overdue order, change future pricing without changing old orders, close a reconciled day, and find evidence of a disputed adjustment. |

### Design principles

1. **Task-first navigation.** The opening screen for operational staff shows their next task, with primary actions placed next to the relevant record. Avoid giving all roles the same Admin menu.
2. **Capture once, verify physically.** Use the digital declared list as the starting point. Preserve declared and verified quantities and the reason/evidence for every correction.
3. **Visible responsibility and state.** Every order screen that needs it shows human-readable order reference, status, responsible person, relevant time and next action. Keep requested, verified, ready and completed distinct.
4. **Make financial consequences clear.** Label estimates, final invoices, folio postings, city-ledger credit, actual receipts and outstanding amounts separately. Use server-authoritative totals throughout.
5. **Recover safely from mistakes.** Preserve unsaved non-sensitive form input when validation fails, explain conflicts and prerequisites, and confirm consequential changes. No silent duplicates or success messages before server confirmation.
6. **Progressive disclosure.** Show the minimum needed for the immediate task. Expand line-item history, evidence, payment details and audit events when needed and authorized.
7. **Privacy by role and context.** Every route, response and action must be scoped by role, permission, assignment or secure customer context. Avoid exposing sensitive contact information and contract terms on shared screens.
8. **One-handed, accessible interaction.** Large quantity controls, visible focused fields, readable labels, status text/icons in addition to colour, and sticky primary action areas on phone layouts.

## 3. Information architecture

The IDs below are stable screen references for requirement traceability and future Figma frame names. A section with a modal or state variant is part of its parent screen unless it requires its own navigation destination. Shared flows are reused rather than redesigned separately for every role.

| Audience | Default entry | Primary navigation | Secondary destinations |
|---|---|---|---|
| Hotel guest | Room QR → Q01 | Start request; My laundry (G01/G02) | Secure order detail, cancel pending request, assistance |
| Walk-in | Counter QR → Q01 | Start request; secure tracking link W01 | Confirmation, collection instructions, assistance |
| Corporate client | Counter QR → Q01 | Submit order; secure email link K01 | Read-only invoices/order history |
| Room boy (Android) | S01 → R01 | Requests, New request, Delivery, Notifications | Assigned detail, item verification, account |
| Cashier (desktop/tablet) | S01 → C01 | Orders, New order, Ready/collection, Billing, Customers, Notifications | Invoice detail, folio, corporate settlement, consolidated print |
| Laundry staff (desktop/tablet) | S01 → L01 | My work, Ready, Notifications | Processing detail and issue resolution |
| Admin (desktop/tablet) | S01 → A01 | Operations; Hotel & QR; People & customers; Catalog & pricing; Billing & close; Reports; Audit | Approvals, configuration, notification monitor |

### 3.1 Shared order model and timeline

| Backend status | Display label | Meaning and next action |
|---|---|---|
| `REQUESTED` | Request received / Awaiting items | Declared list logged, no verified quantities or bill yet. Room boy collects guest items or cashier waits for physical handover. Guest cancellation available while this status holds. |
| `RECEIVED` | Items verified | Every item checked, differences documented; receipt time starts the turnaround clock and assigns the due time. Await assignment/processing. |
| `PROCESSING` | In processing | Assigned processing staff performs selected services. Show issues and due time. |
| `READY` | Ready for delivery / collection | Verified work complete and required issues resolved. Display a calculated bill preview for paid orders within two seconds. Final handoff and billing remain outstanding. |
| `DELIVERED` | Delivered | Guest items returned after final count; invoice/folio charge recorded, with hotel posting status shown separately. |
| `COLLECTED` | Collected | Walk-in items released with payment confirmed, corporate items handed over for period billing, or internal items returned without billing. |
| `CANCELLED` | Cancelled | A valid cancellation occurred; hide normal onward actions. Preserve history. |

The status sequence is server-enforced. Overdue, awaiting approval, verification pending, upload failed, issue unresolved, folio pending and invoice outstanding are separate condition indicators. They do not replace or introduce new order lifecycle statuses. Display the due time calculated from physical receipt in hotel local time (Asia/Colombo). Elapsed hours are meaningful only from receipt for service deadlines; age since submission is useful before collection. Corporate collection status is independent of invoice settlement. Internal orders use the same states without customer, QR or financial records.

### 3.2 Core journeys

| Journey | Screen sequence and successful outcome |
|---|---|
| Guest QR | Q01 → Q02 → Q03 → Q04 → G01/G02; R01 → R03 → V01 → L01/L02 → R04 → C07/A04. Active stay bound request, verified items, delivery, manual folio confirmation and checkout. |
| Guest assisted | R01 → R02 → R03/V01; same subsequent workflow and staff submitter recorded. If duplicate, open existing request or request Admin override. |
| Walk-in QR/advance notice | Q01 → Q02 → Q03 → Q04 → W01; C01 → C03/V01 → L01/L02 → C04/C05 → receipt. No time-slot selection. |
| Walk-in staff-assisted | C01 → C02 → C03/V01 → L01/L02 → C04/C05 → receipt. Existing customer/QR order reused when found. |
| Corporate QR/assisted | Q01 → Q02 → Q03 → Q04 or C01/C02/C03; V01 → L01/L02 → C04/C06 → A13 → K01/K02 → C08/A14. Contract charges accumulated into daily or monthly invoice; later settlement. |
| Internal hotel laundry | C09 → V01 → L01/L02 → C04/C09 handoff. No customer or invoice. |
| High-value charge | C05/R04/A13 → C10 approval request → A12 review → resume original action after approval. No final billing while held. |
| Day-end | A01 → A15 open/reconcile/checklist → A15 close confirmation → A16 cutoff-aware reports. |

## 4. Shared screens and cross-role behavior

### S01 — Staff login

**Users:** Admin, room boy, cashier, laundry staff. **Surface:** staff web and room boy Android. **FR60, FR64, FR65.**

- Include application identity, username, password with show/hide control, sign-in action and support instruction for credentials provisioned by Admin. Provide natural keyboard order, autocomplete where appropriate, and clearly labelled errors.
- Successful sign-in loads the current staff profile/permissions from the server and opens the role's workspace. The user does not choose their own role. A deactivated account, invalid credentials or rate-limited request shows a safe error. Use a busy state to prevent double submission.
- Expired session takes the user to sign-in; a recoverable draft may be resumed after the same authorized user signs in. Revalidate current access before resuming. Avoid exposing staff credentials, passwords or tokens in URLs, logs or screens. Customer QR routes contain no staff login step.

### S02 — Staff notifications

**Users:** all staff, scoped to their role/assignment. **FR05, FR33, FR42, FR51–FR54.**

- Include unread/actionable notifications, event type, order reference, relevant room or customer type (only when permitted), event time and next task. Filter new/relevant events, late orders, needs approval or ready handoff according to role. On Android provide an immediate cue with an in-app list as the reliable place to reopen an event.
- Opening a notification takes the user to the appropriate current record, and acknowledges it. If the record changed, refresh and explain its new status. If assignment was revoked, acknowledge without exposing another staff member's data.
- New QR requests and staff proxy submissions notify the assigned room boy or on-duty cashier and update central work queues concurrently. No need to re-enter a notification's order details.

### S03 — My account and session

**Users:** all staff. **FR60, FR61, FR64.** Show current staff name, role, current permissions in readable language, sign-out and session status. Administrative account changes happen in A03; the account screen has no self-grant or role selector. Provide a session-expired state with sign-in and an access-denied state with a safe return to the workspace.

### S04 — Shared feedback and exception states

**Users:** all roles; use public-safe wording for customers. **FR60, FR65; NFR04, NFR07, NFR12, NFR18, NFR21.**

| State | Required response |
|---|---|
| Loading | Stable skeleton of the relevant content, status text and disabled mutation actions. Respect reduced motion. Avoid indefinite spinners. |
| Empty | Explain why no records exist and the relevant next task, e.g. “No requests assigned to you.” For filters provide Clear filters. |
| Field validation | Inline, specific error and focus on first invalid field. Preserve other form fields. Distinguish missing, invalid and unavailable values. |
| Offline or timeout | Clearly distinguish unsent, pending confirmation and successfully saved. Retain an appropriate in-memory draft, offer retry and check existing record when outcome is uncertain. Never present a queued draft as a successful order/payment or day close. |
| Concurrent modification | Explain that another staff member or customer changed the record. Reload the latest server data, highlight the affected field/status, repeat confirmation if needed. |
| Access denied, expired secure link or invalid QR | Show an appropriate recovery path without disclosing existence of other users' orders or data. |
| Consequential action | Confirm the specific order/invoice/account/business date, action and consequence. Require reason and permission where specified. Disable the confirm button while submitting. |
| Success | Show the server-confirmed reference, returned status, timestamp and next action. Move focus to confirmation. Preserve the visible audit history. |

### V01 — Physical verification and item evidence (reusable staff workflow)

**Users:** assigned room boy, authorized cashier or handler, across all customer channels and Internal. **FR25–FR29, FR31, FR41; BR03, BR06, BR18–BR20.**

- Header: order reference, customer category, permitted identity/room, source QR or staff, tier, submitted time, and “Awaiting verification.” Display overall line count and verified progress.
- Per line: item type, service, declared quantity, independently confirmed physical quantity, checked-condition indicator, catalog/customer handling note and existing issues. Place declared and physical counts side by side, with `−` / `+` controls and numeric input. Bulk normal-condition confirmation may be used only after staff have physically checked each selected line. Every line requires a verified value.
- On count mismatch show the difference and required correction reason. A lower count creates a missing-item flag and mandatory note. A zero physical count is allowed for a missing line with evidence/reason, but an order with no physical items cannot advance. For an unexpected item type or additional item/service line, provide an authorized add-item-at-intake flow preserving the declared list and snapshot pricing (API dependency in Section 12).
- Item issue panel: type (damaged, stained, missing, other), mandatory note, photo capture/select, preview and retry. Damage or stain requires a successfully uploaded restricted photo before verification completes. Keep issue/evidence linked to the exact item. Show “Upload failed — verification incomplete” when appropriate. Never show evidence to customers or unrelated staff.
- Review: declared total count, verified total count, discrepancies/reasons, unresolved issues, selected tier and receipt/due time. Paid orders show available server estimate and that verified quantities determine charges. Internal orders display non-billable status.
- Primary action **Confirm receipt** commits all checked lines, corrections and issues together; server returns `RECEIVED`, receipt timestamp, due time and next queue. Disable confirmation until required inputs and photo uploads are complete. Leave `REQUESTED` if confirmation fails. Required unresolved issues prevent Ready later.
- Mobile interaction budget: open assigned record → verify list inline → optional issue panel → review/confirm. Count input and camera actions occur inside these screens, with no extra navigation required. NFR14's four taps/screens wording requires usability measurement with representative multi-item orders.

## 5. Customer-facing screens (mobile browser)

### Q01 — QR entry and customer identification

**Users:** guest, walk-in, corporate. **FR01–FR04, FR08, FR15, FR23, FR65.**

| Variant | Required contents and action |
|---|---|
| Room QR | Resolve opaque token on server; show validated room number as read-only, service description, Start laundry request, My laundry. No editable room selector. Active stay validation before request. |
| Counter QR | Present two clear choices: Personal/walk-in laundry and Company/corporate laundry. Walk-in identity form: full name and international mobile number (country code and local-friendly input). Corporate: registered company email, valid match confirmation and message to contact cashier/Admin if not matched. No account signup. |
| Invalid or revoked QR, inactive room, no stay | Safe explanation (“This QR code is no longer valid” or “Laundry ordering is unavailable for this room”), retry/rescan where applicable, contact room boy/counter. Keep other room/customer details private. |

Match walk-ins by normalized mobile without exposing an existing customer's private name/history through public lookup. A corporate email match allows submission only; access to invoice/history requires a separately delivered secure link. Avoid presenting private company details or full contract price lists solely on the strength of typed email. Limit repeated submissions and explain retry timing without creating another order.

### Q02 — Item selection, service and tier

**Users:** all three customer types; shared staff item editor for R02/C03/C09. **FR01, FR29, FR35, FR36, FR39–FR41; NFR13.**

- Include searchable/grouped active garment/item types (configured by Admin), quantity stepper and numeric entry, selected item summary, add/remove item, service per line and optional handling instruction. Avoid mandatory images or unnecessarily long item lists. Each item/service combination is a unique line; allow the same type for different services.
- Required service choices from SRS: Wash & Fold, Wash & Iron/Press, Iron/Press Only, Dry Cleaning, Stain Removal/Special Treatment. Select a service for each line; explain what it includes using agreed descriptions. Special handling notes/flags appear on the review and staff item record; they require API support if customer-specific (catalog-level notes already exist).
- Required tier choices from SRS: Normal (24 hours), Express (12 hours), Fast (4 hours / same-day). Show server-configured surcharge and elapsed turnaround from **verified receipt**. Use server-provided available service/tier combinations; if configuration differs from SRS, resolve it before release instead of advertising invented times or charges.
- Show applicable LKR unit rates and live server-backed estimate where authorized, selected quantity, tier surcharge, and item count. Flag missing rates as unavailable and provide assistance; never substitute zero for an unconfigured paid rate. If a corporate rate cannot safely be shown before secure access, label contract pricing and estimate unavailable until verified/staff-assisted. Tax shown as an estimate only when the server supplies it.
- Sticky review action once at least one item/service and one tier are selected. Preserve selections when the customer goes back. Quantity and selection errors are inline. Avoid an extra screen per garment, service or special handling flag.

### Q03 — Review and submit order

**Users:** all customer types. **FR01, FR03–FR06, FR08, FR10, FR15, FR18, FR35–FR41, FR54.**

- Display identity summary (guest room, masked mobile, or registered corporate email), selected items/services/declared quantities, special handling, tier/turnaround, available estimated amounts in LKR, surcharge/tax estimate where applicable and the channel's billing instruction. Provide Edit items and Edit identification links without losing the draft.
- Guest: collection from the room and charge to folio at checkout. Walk-in: bring items to counter; pay when collecting completed laundry. Corporate: present under company account, invoice per contract cycle; no per-order payment.
- Optional notification preference (WhatsApp/email/system default; available contact and permission required) can be selected inline, with no additional required step. Provide privacy-friendly explanation of why contact details are needed. Corporate invoice links always go to registered company email.
- Primary action **Submit request**. After server confirmation move to Q04. If a guest duplicate is detected, show safe “You already have a pending laundry request” and link to G01 after stay-code verification or contact room boy. Never reveal the existing order to an unverified QR scanner. If price/stock configuration changed during entry, refresh affected choices and ask the customer to review again. A rate-limit or connection error preserves non-sensitive selections and avoids duplicate confirmed requests.

### Q04 — Request confirmation

**Users:** all customer types. **FR05, FR06, FR15, FR17, FR21, FR51.**

- Immediate success screen: human-readable order reference with copy control, status Requested, list of submitted items and quantities, selected tier and estimated duration after verified receipt, submission time and clear next step. Price, if shown, is an estimate until physical verification and final billing.
- Guest: “Your room boy has been notified” only after enqueue confirmation, await collection; link to My laundry (G01). Walk-in: “Bring your items to the laundry counter”, display secure tracking link with copy action, show notification delivery state only if known. Corporate: “Deliver items under your company account”; explain invoices are sent to registered company email per cycle. Do not disclose corporate history to someone who only entered an email.
- Provide an accessible success state and Return home/Done action. A message queued for delivery is labelled as queued, not confirmed received by the recipient.

**QR journey budget (NFR13).** Scan → identify → choose items → select services and tier → flag special handling → review → confirm. Q02 combines three of these steps in one screen; Q04 is the post-submission receipt. There is no mandatory registration, separate booking calendar or payment-in-advance screen. The counter choice is part of identification.

### 5.1 Hotel guest

**Primary goals:** request laundry quickly, understand collection/delivery timing, review stay charges and correct an uncollected mistake. Room QR is the entry point; one active stay binds request and history.

#### G01 — My laundry access

**FR10–FR12, FR65; NFR07.** Room token context plus specific current-stay access code (agreed architecture), input with show/hide, concise instruction to ask hotel staff for the code, and View my laundry. No password account. An invalid/expired code, checkout, revoked QR or inaccessible stay returns a privacy-safe error without revealing any orders. Code rotation by Admin immediately invalidates the old one.

#### G02 — Current stay history and order detail

**FR11, FR12, FR41, FR51.** Current and past orders for this stay only, reference, submitted time, status, tier, item summary, last update and relevant due/delivery time. Detail shows declared/verified items where available, timeline, customer-safe changes, estimated bill or finalized folio charge when available, and clear next step. No private damage photos or staff-only notes.

Show Cancel request only while `REQUESTED`; confirm the order reference and explain that collected items cannot be cancelled here. On success show Cancelled and send cancellation notification. If staff verified the order concurrently, show new status with contact instruction instead. Previous stays are inaccessible even if the physical QR remains in the room.

### 5.2 Walk-in customer

**Primary goals:** give advance notice or order at counter, bring items once, know when to collect and understand the amount payable. Personal QR → Q01–Q04; staff-assisted alternative at counter.

#### W01 — Secure order tracking

**FR15–FR17, FR41, FR51–FR54; NFR07.** Enter directly from a non-sequential, unguessable tracking link sent via WhatsApp/SMS. Show one authorized order reference, status timeline, declared/verified item summary, tier, last update, due time once received, customer-safe estimated/final amount, collection/payment instruction and completed receipt summary as available. Show “Awaiting physical handover” clearly for Requested, then Ready for collection and Collected distinctly.

Tracking requires the secure token, not the mobile number or reference alone. A stale, revoked or invalid token leads to safe “Ask the counter for help with your tracking link” state. No public list of orders by mobile number. An optional existing API capability for pre-receipt cancellation may be shown only if hotel approves it for walk-ins; the SRS specifically requires guest cancellation.

### 5.3 Corporate client

**Primary goals:** submit recurring items quickly, use the correct company account, reconcile orders and invoices with agreed credit terms. QR → Q01–Q04 or cashier-assisted. Company clients do not self-register or change their own account terms.

#### K01 — Secure company order and invoice history

**FR18, FR21, FR23, FR24, FR65; NFR07.** Open using a securely delivered link tied to the registered company email. Read-only account header, company name, billing cycle and approved credit terms, orders with references/status/period, invoices with number, date, due date, LKR total, paid/outstanding status, and date/period filter (authorized account only). Selecting an invoice opens K02 through the same properly scoped authorization. Show empty history and expired-link recovery safely. Never authorize access from an email entered in a QR order form alone.

#### K02 — Corporate invoice detail

**FR20, FR21, FR24, FR43, FR49, FR50.** Invoice number, bill-to company, issue date, daily/monthly coverage, due date, order references and lines (item, service, verified quantity, frozen rate, surcharge), subtotal, tax rate/amount, original total, adjustments, amount received and outstanding/credit status in LKR. Authorized read-only print/save option using a printable invoice layout; no payment gateway, account edits, staff-only information or other clients' contracts. An adjustment must remain distinguishable from original charges. If another invoice is selected, the server validates the account scope again.

## 6. Room boy — Android staff application

The room boy's workspace is a mobile task list for assigned guest collections and deliveries. Keep the next action reachable with one hand, reuse the same item line layout as the counter, and minimize scrolling or keyboard entry while handling laundry. Use S01–S04 and V01 as shared screens; no new housekeeping role is assumed.

### R01 — Assigned requests and deliveries (home)

**FR05, FR09, FR13, FR33, FR34, FR60.**

- Include room boy name, actionable counts, tabs/filters for Awaiting collection, In progress, Ready for delivery and History, unread alerts, and a New request action. Default awaiting-collection list sorted by submission time oldest-first. Highlight overdue and urgent tier with text, due time, and elapsed time; keep oldest-first as the default pickup sequence.
- Each request card shows room number, order reference, status, submitted time/age, item count or concise item summary, tier, and next action (View/Collect, Deliver, View history). Show which due times are provisional until receipt.
- Search own assigned rooms/order references, refresh, and open detail. Empty state explains no assigned requests. A different room boy's order cannot be opened using a guessed ID. A new request alert moves into the same list without a duplicate entry.

### R02 — Create a guest request on behalf of a guest

**FR05, FR08–FR10, FR35, FR36, FR65.**

- Select/search assigned active guest room/stay, show room and current occupancy context permitted to the room boy, and indicate a known existing unresolved request before starting the item entry. Never select a historical stay or another room boy's room without authorized reassignment.
- Use Q02 item editor for quantities, service type per item, tier and special handling, a compact review, then Submit request. System records source Staff, room boy submitter and stay; alert appears centrally and in own queue.
- Duplicate response opens the existing assigned request; Admin override requires A12 and is never bypassed by creating another request offline. If the guest checked out while editing, refresh stay and explain. Stay code is for guest history access; it is unnecessary for authorized staff proxy entry.
- **Mobile screen budget:** assigned room selection → item/service/tier entry → review/submit → verification V01 when physically receiving. Inline issues are expandable panels. Submission alone remains Requested; the success state links directly to Verify now if the items are present.

### R03 — Guest request detail and pickup verification

**FR13, FR25–FR29, FR34, FR60.**

- Show reference, room, active stay confirmation, status timeline, declared item/service/quantity list, tier, handling instructions, elapsed time, assigned room boy and authorized processing assignment if available. Provide a primary Verify items action only for a valid Requested order.
- Reuse V01 for physical counts, notes, camera evidence and receipt confirmation. Show verified values and due time afterwards with read-only correction trail and issue status. Permit viewing assigned order progress and staff notifications without duplicate record entry.
- If guest cancels before receipt, show Cancelled and remove the pickup action. If assignment changes, the order is no longer editable by the previous room boy.

### R04 — Guest final delivery and folio confirmation summary

**FR34, FR41–FR44, FR51; BR24, BR29–BR30.**

- Show Ready order, room/active stay, item/service list and verified quantity against actual return quantity for each line. Require the room boy to confirm the complete physical handoff; unresolved discrepancies are held for review. Free-return items remain included in the count with LKR 0 charge.
- Show server bill preview and “Charged to guest folio at checkout.” Show verified quantity × frozen unit price, eligible surcharge, applicable tax and any approval hold. A room boy does not enter card or cash details for a guest folio delivery. If high value, open C10 approval request; return to delivery after authorized approval.
- Primary action **Confirm delivery** produces Delivered, invoice and folio charge record. Success shows reference, actual delivered time, billed amount and folio status (pending hotel posting or posted). Cashier/Admin confirms hotel posting in C07. A failed or uncertain delivery keeps the action pending until server outcome is checked. Do not show Delivered when the handoff count or financial prerequisites failed.

## 7. Cashier — counter web/tablet workspace

The counter is optimized for quick search, existing QR requests, physical intake, payment and collection. Use desktop tables with a side detail panel and a stacked tablet layout. Separate customer categories in filters and workflows to prevent accidentally billing corporate or internal laundry as walk-in.

### C01 — Counter order queue and lookup (home)

**FR05, FR14–FR19, FR25, FR33, FR34, FR55.**

- Include search by order reference, normalized walk-in mobile or corporate account/company name. Filters: category, status, source (QR/staff), date/time, tier, overdue, and actionable vs. completed. Show awaiting physical handover, received, in processing, ready and collection states. Guest orders are visible only where cashier responsibilities and permissions allow.
- Record row/card: reference, category/customer or masked contact as needed, room if applicable, source, item count, tier, submitted/received/due times, status, responsible staff, next action. Use an alert indicator for new QR requests and overdue orders. Match/search first when a customer arrives.
- Primary actions: Find QR order, New walk-in, New corporate, Internal order, Ready for collection, Notifications. Opening an existing request leads to C03 without re-entry; new entry leads to C02. If several matches exist, show exact category/reference/time and require explicit selection.

### C02 — Customer and account lookup

**FR03, FR14, FR16, FR18, FR19, FR23, FR65.**

- Walk-in: normalize mobile, search existing records, display matching name and masked contact to authorized cashier, select existing customer or create basic identity with name and mobile for new customer. Show existing pending QR requests before New order. Do not create duplicates or customer password accounts. Capture corrected contact/preference only through authorized edit flow (A06/Section 12).
- Corporate: separate active-company account search by name or registered email, display account status, verified registered contact, billing cycle and authorized contract context. Select registered account and check for a QR request. No match/inactive account blocks entry and directs cashier to Admin. Never fall back to general walk-in identity or share rates with unrelated customers.
- Guest context for cashier-assisted handoff uses the active-stay and assigned order lookup rather than walk-in identity. Internal laundry bypasses customer lookup entirely.

### C03 — Staff-assisted entry and intake detail

**FR09, FR14, FR18, FR25–FR29, FR35–FR41.**

- If new, show customer/account context, item editor (Q02), quantity/service/tier selections, optional handling and server-backed pricing estimates; submit as Staff source. If QR exists, load declared list and order context directly with no need to retype. Editable pre-confirmation item rows must preserve a correction trail after the order is recorded.
- Show declared versus verified values and run V01. The order moves to Received after successful physical checks only. For a walk-in/corporate customer who has not arrived, leave Requested in queue. Show reference and tracking-link/receipt cue after success.
- If a QR request is cancelled or received by someone else, refresh; do not create a substitute order silently. Preserve current item selections on validation; distinguish missing price, invalid identity and evidence-upload failures.

### C04 — Ready-for-collection queue and handoff

**FR30, FR34, FR37, FR41, FR42.**

- List only eligible Ready orders for the cashier's responsibility, filter category, search reference/customer and show due/ready timestamps, item count, unresolved issues or high-value approval, and applicable billing obligation. Open order to review final item quantities side by side with actual items returned.
- Route Walk-in to C05 (record payment/collection), Corporate to C06 (account handoff), eligible Guest to R04 (guest delivery/folio, cashier variant), Internal to C09 (non-billable collection). Missing/mismatched final items stop completion and direct staff to issue resolution, without silently editing verified quantities.
- Ready means prepared for handoff, not payment, collection or invoice settlement. Invoiced/paid/folio states have their own labels.

### C05 — Walk-in bill, discounts, payment and receipt

**FR37, FR41–FR46, FR49–FR51; BR29–BR33, BR37–BR38.**

- Header: order reference, bill-to customer and verified final handoff count, approval state. Server-generated breakdown by garment/service, verified quantity, frozen unit price, line amount, free returns, tier surcharge, tax rate/amount, subtotal, gross, adjustment, payable and remaining balance. Identify preview vs. final invoice; do not directly edit the server total. If prices/tax changed before finalization, display refreshed result and reconfirm.
- Authorized discount panel (`APPLY_DISCOUNTS`): choose coupon code or manual amount, display validity/unused result or required reason, server-recalculated discount and payable. An invalid/used coupon, stale total, excessive discount or missing permission blocks applying it. Show a reason and audit record for manual discounts.
- Payment method selection and split rows: Cash (amount received; change if recorded), Card (exactly last four digits), Bank transfer (reference), or City ledger only for approved credit workflows. Input only method-specific fields. Never capture full card number, CVV or online banking credentials. City ledger is labelled open/credit transfer, excluded from settled cash. For multiple accepted payment methods, each row has amount and required reference. Show sum and amount remaining. Disable confirmation until server-calculated payable and allocations reconcile exactly; zero payable requires no positive payment rows.
- A high-value order opens C10 approval request and remains held until approved for current amount. A closed business date blocks writes. A retry after uncertain confirmation first looks up the payment/invoice rather than recording cash again.
- Primary action **Record payment and confirm collection** atomically records authorized payments/adjustment, invoice and Collected status. Receipt view includes invoice number, reference, issue date, lines, tax/discount, payable, payment methods with masked references and paid/remaining status. Offer Print receipt. Existing invoices are read-only and later authorized corrections use C08/A14.

### C06 — Corporate handover and account charge

**FR18, FR20, FR21, FR34, FR41, FR42, FR51.**

- Show company account, reference, Ready items, verified vs. returned count, relevant contract rate snapshot, estimated charge and billing cycle/credit terms. Explain that the amount accumulates into the next daily/monthly corporate invoice. No per-order cash collection is required under the default contract workflow.
- Confirm checked quantities to change order to Collected. Surface invoice/period status separately. If preview or rate unavailable, resolve with Admin before claiming billing success. Any high-value approval applies before final invoice generation under the agreed billing workflow. Order handoff should never create duplicate period charges.

### C07 — Guest folio posting

**FR34, FR41, FR43, FR49; SRS pp. 8, 21; accepted architecture.**

- Find active stay/room, show pending and posted laundry folio charges, reference, invoice number, amount in LKR, invoice/adjustment status, posting destination/status and hotel external reference. Bill-to stay must match; a different occupant's stay cannot be selected.
- Current manual workflow: staff post the authorized charge in the hotel system and then **Confirm posting**, with reference where available, amount review and server confirmation. Failed posting remains pending. When hotel integration contract exists, show automatic posting result and recoverable failure explicitly.
- Checkout remains blocked while unfinished laundry or outstanding non-cancelled folio charges exist; show the specific items that need resolution (A04). Folio posting is not a walk-in cash receipt.

### C08 — Corporate invoice settlement and invoice lookup

**FR21, FR43–FR47, FR49, FR50.**

- Search invoices by invoice number, period, company/customer, type and status with role-scoped results. Detail reuses the invoice summary from C05/K02, shows original immutable lines, adjustment history, payment rows, credit/open balance, due date and latest status. For corporate, approved account may already have city-ledger/open credit amount. Do not treat credit transfer as physical receipt.
- Record actual settlement against the current outstanding amount, selecting cash/card/bank transfer with amount and conditional reference. Permit agreed partial settlement and show remaining balance; reject overpayment or stale balance. Show paid/open city ledger distinction and history. Cashier may request permission-gated discount/adjustment under the authorized policy, while invoice adjustment administration is in A14.
- Read-only print layouts for invoice and receipt, with safe masked references. Consolidated bill/split actions open C11 only where eligible. No direct deletion/edit of issued invoice amounts.

### C09 — Internal hotel laundry entry and handoff

**SRS p. 9, BR18–BR24; accepted architecture; FR25–FR37 operational portions.**

- New internal order is a clearly labelled non-billable category in the staff order form/queue (hotel linen, staff uniforms or configured items). Select item types, quantities, services, tier and handling notes; no customer identity, QR, payment, price or invoice fields. Use same physical verification steps V01 and processing assignment/queue.
- Ready internal handoff requires verified return counts, recipient/internal department context if required by hotel policy, and Confirm internal collection. The record shows status, item counts, times, staff and audit events, with no financial transaction. Distinguish internal work in reporting totals.

### C10 — Request high-value approval (shared billing dialog)

**FR42, FR61; BR30.** Show reference, verified estimated/actual charge, active LKR threshold, reason for hold, review prerequisites and Request Admin approval. When possible include status and timestamp, approver and approved amount after response; allow safe recheck via refresh. Approval is bound to current totals and tax snapshot; changed totals require review again. Cashier and room boy cannot self-approve. Admin handles A12; do not continue final billing or fabricate a payment while held.

### C11 — Invoice splitting and consolidated bill

**FR45, FR47 (Could Have); BR32, BR34.**

**Web rebuild scope — FR45 partially implemented.** A cashier can split one payment across methods. Allocating an invoice to two customers is deferred until accounting confirms the allocation, tax, discount, rounding and refund rules. BR32 still applies to that future workflow.

- **Split by payment method:** use C05 allocation rows and reconciliation. Multiple method receipts belong to their source invoice, with each amount/reference distinguishable.
- **Split between two customers:** proposed authorized flow selects original eligible bill/order, confirms both bill-to customer identities and stay/account applicability, specifies allocation per eligible charge line or an approved allocation rule, displays original and each allocated total including tax/discount, remainder and approval. Confirm only when allocations reconcile exactly and no source amount is duplicated. Show linked resulting invoice references/audit. This variant is design-ready for review; the approved accounting policy and backend implementation are required before enabling it.
- **Consolidate:** search/select two or more eligible orders or invoices of the same bill-to customer (guest must have matching stay), period/amount/settlement and original references. Show selected and excluded records with reason, combined line items, LKR total, paid and balance. **Print consolidated bill** creates a clear single printable document retaining source references. Existing billed records may be combined into a statement without creating extra charges. A new consolidated invoice over unbilled orders requires source-allocation validation. Never silently combine different customers, cancelled bills, or already billed charges into a new receivable.

## 8. Laundry processing staff — web/tablet workspace

The processing workspace is a focused assigned task queue. Staff need garment counts, process instructions, tier, elapsed time, issues and next stage. Customer contact details, payment references, other clients' rates and unrelated queues are not part of their work view.

### L01 — My assigned laundry work (home)

**FR29–FR33, FR60.**

- Default Received and Processing work assigned to the authenticated staff member. Status filters (Received, Processing, Ready, Completed), category including Internal, tier, overdue and search by order reference. Show item count, due time, received time, elapsed time, tier, key service/handling instruction and issue indicator. Recommended sort due time then oldest receipt, with an explicit sort option. The overdue flag comes from the server.
- Action: open next order/detail; receive assignment or urgent notification through S02. Admin assignment is A02, no self-assignment to another order. Empty view explains no work assigned and links to refresh/notify supervisor through existing staff process.
- Preserve a tablet-friendly row/card view with comfortable touch targets and consistent status wording. No estimates or financial widgets unless required for a permitted task.

### L02 — Processing order detail and progress

**FR25–FR34, FR37, FR41, FR51; BR21–BR24.**

- Header: reference/category, assigned staff, status, verified item count, verified receipt time, due time and tier. Per item: name, service, verified quantity, special handling, free-return eligibility and required issue status. Show issue detail/evidence only for permitted assigned staff.
- Single next-stage action based on server state: Received → **Start processing**, Processing → **Mark ready** when verification complete and all required issues resolved. Never use an unrestricted status dropdown to skip or reverse. Record actor/time automatically. Show ready confirmation, next handoff owner and calculated preview for appropriate staff through billing view. Internal Ready uses same operational path without pricing.
- Item-level **Return without charge** where authorized (`APPLY_DISCOUNTS` plus assigned processing/Admin scope): select line, reason, preview label “Free return — LKR 0”, preserve record and count, confirm. Do not delete garment. Existing order snapshots remain available in audit.
- If time expires, display overdue condition, alert Admin, keep legitimate next-stage action available. Stale state/assignment change reloads and stops unauthorized update. Ready remains blocked for unresolved required issues.

### L03 — Item issue and resolution

**FR27–FR29, FR32, FR34, FR37, FR63.**

- Open exact item with declared/verified context, issue type, original note/time/staff, restricted photo preview, current resolution state and history. Allow assigned staff to log newly found damage, stain or missing item during processing, with mandatory note and required photo evidence, subject to backend support. An issue panel must be keyboard/touch accessible with upload progress and retry.
- Resolution form: resolution note, actor/time captured, approval/acknowledgement if required by hotel policy, authorized resolve action. Admin review or acknowledgement is A12/A18. Preserve original issue/evidence and add resolution information. If unresolved, Mark ready remains disabled with explanation.
- Recheck verified return count in L04 prior to handoff staging. Do not use free-return marking as a substitute for documenting damage or missing items.

### L04 — Ready handoff staging

**FR34, FR41, FR51.** Show Ready orders, verified item list, quantity check before transferring to responsible room boy/cashier, destination workflow (guest delivery, counter, corporate or internal), responsible intake/handoff staff and ready timestamp. The operational Ready transition and notifications inform handoff staff; final customer delivery/collection confirmation and billing take place in R04/C04–C06/C09 under their assigned responsibilities. A packaging/transfer check can be an inline working checklist without inventing an extra order status. Mismatches escalate to L03 instead of finalizing the order.

## 9. Admin — management web workspace

Admin's screen hierarchy supports exception management, configuration and accountability. Use a persistent grouped navigation, page title, searchable tables, clear section tabs, and context-specific action panels. No financial or sensitive action becomes available solely because the operator is Admin; explicit grants apply where specified.

### A01 — Operations dashboard

**FR05, FR30, FR33, FR42, FR48, FR51, FR53, FR55.**

- Display business date, last update and data availability. Prioritize work requiring action: overdue orders, unassigned Received orders, pending high-value approvals, duplicate exceptions, pending guest folio charges, failed notifications and open day-end. Show live operational counts by Requested, Received, Processing, Ready and completed, with customer-category filters and source context. Each count opens the corresponding filtered record list.
- Show ordered exception list with reference, permitted room/customer category, tier/deadline or hold reason, accountable staff and action to review. Use last updated and visible refresh. Clearly identify separately “Reports through [last closed date]” for financial reporting access. Metrics from reports must respect the last completed day-end; live operational counts are separate.
- Do not add predictive analytics or revenue trend charts in the core SRS design. Prioritize action destinations over decorative dashboard elements.

### A02 — Order oversight, assignment and detail

**FR05, FR10, FR13, FR25–FR34, FR60, FR63.**

- All authorized order categories, search reference/room/customer, filter status/source/assigned staff/tier/date/overdue, with item count, received/due/completed times and flags. Include history and cancelled records. Tab or detail panel shows complete timeline, declared/verified/handoff counts, issues/evidence, price snapshot or Internal, related invoice/folio and staff actions.
- Assignment control: choose active eligible laundry staff for verified orders, show current assignee, availability information only if supported, confirm assignment and audit. Staff cannot skip intake. Reassignment must respect server lifecycle and approved policy; when unsupported, show action unavailable and why. View delay/issue and route to responsible staff. Duplicate override and high-value approval are handled in A12.
- Support audited search and drill-down into the underlying record from reports, alerts or audit. Admin may supervise and resolve authorized exceptions; normal processing transitions belong to the assigned processor. No unrestricted status edit or direct change to recorded quantities/invoice totals.

### A03 — Staff accounts, roles and permission grants

**FR60–FR64; BR43–BR47.**

- Staff directory: display name, username, role, active/deactivated state, granted permission summary, created date and search/filter. No raw password or hash. Row actions View/Edit, Manage permissions, Deactivate/Reactivate as authorized.
- Create/edit form: unique username, display name, one role (Admin, Room Boy, Cashier, Laundry Staff), new password input for creation/reset with validation and show/hide, optional password reset on edit, status. Display backend rejection for duplicate usernames, changing own role, last Admin protection or assigned open work constraints. Existing passwords are never displayed.
- Permission editor shows readable descriptions for `EDIT_PRICES`, `APPLY_DISCOUNTS`, `CLOSE_DAY`, `ADJUST_INVOICES`, `APPROVE_HIGH_VALUE_ORDER`, `MANAGE_QR`. Grant/revoke explicitly; show current grant and recorded history when API supports it. Highlight effect and responsible Admin, then confirm. No implicit permissions based solely on role.
- Deactivate confirmation explains immediate access removal and identifies outstanding assignments needing reassignment. Staff should lose access on subsequent server requests. Existing order/history records remain. Audit all account changes and grants/revocations; provide safe link to A18.

### A04 — Hotel rooms and guest stays

**FR02, FR08–FR13, FR34, FR65; SRS hotel folio workflow.**

- Room directory: room number, active/inactive room, occupied/available, current stay context, assigned room boy, QR status, unresolved request condition. Search room, filter occupancy and assignment. Room detail contains current stay and restricted historical stays without leaking to customer pages.
- Add room: unique room number and optional eligible room boy. Assign/reassign room boy via active staff selector, confirm consequences for future/current orders as policy permits. Do not silently transfer historical responsibility.
- Check-in form: selected active room, existing or new guest customer, required name, approved contact details/notification preference, check-in datetime. Create a distinct guest stay. If occupied, require correct checkout of previous stay first. Server generates a stay access code displayed once via authorized screen for hotel staff to communicate safely to guest. Rotate code with warning that previous code stops working.
- Checkout view: current stay, unfinished laundry (Requested/Received/Processing/Ready), pending non-cancelled folio invoices, posting status and any approval holds. Link to order resolution A02/C07. Confirm checkout only when prerequisites satisfied; show checked-out timestamp. Hotel staff maintain this list manually until PMS integration exists. Do not implement fictitious hotel API values or reservation management.

### A05 — QR code management and print

**FR02, FR07; NFR08; BR07.**

- Directory of room QR records and one counter QR: kind, room label or counter label, active/revoked state, generated time/issuer. Search/filter and identify missing active codes. Display room occupancy status separately where relevant.
- Explicitly authorized Admin with `MANAGE_QR` can generate, regenerate or deactivate. Generate opens a preview containing scannable QR with opaque token/URL, printable room/counter label outside the encoded payload, simple Scan for laundry instruction and help text. Download/print in standard QR paper format and test scanning on both platforms.
- Raw QR tokens are not retrievable from stored hashes; print/download immediately after generation or follow approved rotation if original printing is lost. Existing QR management list/read capability is a backend dependency. Rotation confirmation explains the old code stops immediately and replacement must be physically displayed. Deactivation preserves history. Test scanning an old code produces Q01 invalid state. Audit every action.

### A06 — General customer directory and notification preference

**FR16, FR19, FR54, FR65.**

- Separate guest and walk-in identity lists from corporate accounts (A07). Search permitted name/mobile/email, filter category, active state, preference. Row: name, masked contact where sufficient, customer type, linked stay or customer record, preference and latest relevant order link. Detail permits authorized contact/preference changes per agreed scope. No password/username registration for customers.
- Notification preference selector WhatsApp/Email/System default, show available contact destination and verify required contact format. For guest, hotel-provided details belong to correct stay/customer. For walk-in, normalized mobile identifies existing record and changes must not create duplicates. Customer preference is reversible, applies to future messages, and corporate invoice delivery remains restricted to registered email.
- Allow secure customer self-preference only within an authorized stay/tracking context if implemented. Public QR email/mobile identification alone cannot modify existing customer account preferences. A06 is the staff fallback; policy/API must support safe changes.

### A07 — Corporate account administration

**FR04, FR18–FR24; BR14–BR17.**

- Distinct corporate list: company, registered email (authorized view), contact, Daily/Monthly cycle, credit days, status, contract-rate completeness, open invoices/outstanding amount where available. Search company/email, filter active/inactive or cycle. View company detail with profile, contract pricing, order history and invoice/settlement tabs.
- Create/edit form: name, unique registered company email, applicable mobile, billing cycle daily/monthly, credit days/terms, notification preference, active state. Only Admin provisions/modifies/deactivates. Direct contract-rate management to A10 scoped to that client; define effective date, service and item. Show missing contract rate warnings; prevent confusing corporate accounts with walk-ins.
- On email change explain existing invoice-access links may be invalidated. Before deactivation or billing-cycle change, identify unresolved/unbilled orders and pending obligations; block where the server requires completion. Preserve historic contract rates, invoices and source orders. Show authorization and audit confirmation.

### A08 — Garment/item catalog and service types

**FR29, FR36, FR38, FR39.**

- Catalog tabs Item Types and Service Types, searchable active/inactive lists, linked pricing completeness and Add item/Add service. Item fields: name (e.g., selected from actual garment list), optional handling note, active state. Service fields: name and active state. Edit, deactivate or reactivate with confirmation; existing orders retain snapshots and history. Show duplicates/invalid names and usage consequences.
- Ensure five SRS services are available and combinable with each configured tier: Wash & Fold, Wash & Iron/Press, Iron/Press Only, Dry Cleaning, Stain Removal/Special Treatment. No fixed inventory of garment names or unapproved prices in design. Admin can add a new garment (including a dress), edit handling instructions and configure its rate in A10.
- After changes, show successful save and shortcut to required pricing. An item/service with missing applicable price cannot be ordered as a paid service until configured. Admin-only catalog changes and sensitive pricing are distinct actions.

### A09 — Service tiers and surcharge configuration

**FR35, FR39–FR40; BR25, BR28.**

- List tier name, turnaround hours, surcharge percentage per current schema, active status, last configured date/history as available. SRS baseline Normal 24 h, Express 12 h, Fast 4 h; display current server values and flag configuration differing from the approved SRS.
- Add/edit permitted tier name, turnaround hours, surcharge percent and active state under Admin with `EDIT_PRICES`. Inputs positive hours, nonnegative surcharge, accepted precision. Show preview of how the surcharge affects a representative configured price without creating fictional production rates. Confirm changes affect new submissions, preserving captured surcharge on existing orders.
- Do not offer a same-day guarantee based on a guessed opening time; show elapsed service duration after verified receipt. Exact tier name/surcharge configuration and hotel operational restrictions require validation with client.

### A10 — Pricing tables and effective-dated rate history

**FR20, FR38–FR41, FR61, FR63; BR15, BR27–BR28.**

- Selector for customer type Guest/Walk-in/Corporate and corporate account where applicable; item type, service type, status (active/future/historical), effective-date filter. Matrix/list with item, service, scope/account, unit price LKR, effective from/until, current status and previous price. Separate scopes visually and never change another customer's table by accident.
- Add/replace price with scoped item/service/account, new decimal unit price LKR, effective start/end and review of existing vs. new rate. Show which orders are affected (new submissions after effective change) and confirm. Require Admin plus `EDIT_PRICES`; detect overlapping effective periods and missing price combinations. Audit previous/new rate, actor and time. Keep existing order pricing immutable.
- Offer a pricing coverage view to locate missing garment/service prices for each channel, including contract rates. This supports release setup without inventing values. Provide preview/read-only access for Admin lacking edit grant. No bulk overwrite with hidden scope changes.

### A11 — Billing configuration (tax and approval threshold)

**FR42, FR50, FR61, FR63; BR30, BR38.**

- Tax tab: current effective percentage, effective date/time, rate history, Add new tax rate (Admin plus `EDIT_PRICES` as current API). Enter percentage/effective date, validation and review. A configured tax is applied to charge totals at billing time; earlier issued invoices retain their tax snapshots. Do not hard-code production tax or silently make an invalid configuration 0%.
- Approval threshold tab: current configured LKR threshold, status if missing, change threshold input and required Admin authorization. Explain orders above threshold require approval before billing. Display history and audit linkage if exposed by API. Preserve approved amount context on existing requests; recalculate/reapprove when required by the server.
- Configuration preview uses clearly marked example or actual selected item values under the server's policy. Show Save confirmation and validation/errors for missing or invalid values. Scope includes default notification configuration under A17.

### A12 — Approval and operational exception centre

**FR10, FR28, FR33, FR42, FR61, FR63; BR09, BR20, BR30.**

- Queue tabs High-value approval, Duplicate guest request, Unresolved item issue/overdue exception. Show order reference, type, responsible staff, request/issue time, reason, urgency and pending/resolved state. Drill into the source record rather than asking for duplicate entries.
- **High-value detail:** verified items, current calculation including tax/surcharge, threshold, requested amount, requester, prior approval if any, changed-total warning. Admin with `APPROVE_HIGH_VALUE_ORDER` confirms approval for exact amount/tax context. Save actor/time/decision; return linked task to room boy/cashier or corporate billing. Decline/return-for-correction state requires explicit workflow support if enabled; a held order stays blocked until valid approval.
- **Duplicate override:** display original unresolved stay order, room and active stay, status, authorized reason and consequence (one exceptional additional request). Confirm explicit Admin override and log. Do not hide prior order or expose its details to an unverified guest.
- **Issue/overdue review:** display issue type/note/restricted photo, assigned staff, time/due breach, resolution record and allowed acknowledgement or reassignment action. Preserve evidence and require reason to resolve/acknowledge; release Ready only when record satisfies business rule. Automatic overdue flag remains a condition, not a manual status edit.

### A13 — Corporate billing cycle and invoice generation

**FR20, FR21, FR24, FR41–FR44, FR49–FR53.**

- Corporate billing overview: company, cycle, period due, unbilled collected orders/count, eligible amount, existing invoice status, outstanding/credit days, last generation date. Search/filter client, period and billing state; link A07 profile and C08 settlement.
- Generate invoice form: select one active company's configured Daily/Monthly cycle and valid completed period. Preview eligible order references and verified lines at frozen contract rates, excluded already billed or cancelled records, period start/end, credit due date, current tax, item total/surcharge and total LKR. Highlight approval holds and missing rates. Do not allow incomplete daily or monthly periods, overlapping already-issued charges or arbitrary period edits.
- Authorized action **Generate invoice** commits source allocation, invoice/lines and credit/payment status, with invoice reference, issue date and due date. Display emailed secure-link delivery as queued/sent/failed based on server evidence. Reopening invoice must return existing record rather than issuing a duplicate. The period billing operation should run as scheduled/agreed by the client, with manual Admin action where supported. Scheduler and comprehensive invoice listing/preview remain API dependencies.

### A14 — Financial records, coupons, adjustments and consolidated billing

**FR41–FR47, FR49, FR50, FR61, FR63.**

- Invoice list/detail extends C08 with Admin-authorized oversight: filter number, customer category/company/stay, status, billing period and date. Show original immutable invoice, line allocations, adjustment ledger, payment allocations and current payable/settled/open credit/remaining. Print appropriate receipt or bill; accessible only to permitted staff.
- Coupon management: code, type Fixed LKR/Percent, configured value, valid-from/until and active/used status. Create authorized coupon (`APPLY_DISCOUNTS` plus Admin), validate nonnegative/positive limits per server, validity window and single use; show used and expired states, reference when redeemed. No invented promotion amounts. Revoke/deactivation if supported must preserve redemption history.
- Adjustment panel (`ADJUST_INVOICES`, authorized Admin policy): choose Cancellation, price change or permitted discount; show original/current payable, amount/change, existing settled/credit value, required reason, proposed resulting balance, approval impact and related order/folio. Confirm linked signed adjustment, never mutate or delete original invoice. If paid amounts exceed adjusted obligation, show a hold and approved refund/reversal procedure; existing positive-only payment schema and policy need resolution for cash outflows. Do not mark refunded merely because adjustment is recorded.
- Provide C11 consolidation/split review with appropriate authority. Same-customer/stay statement uses source invoice IDs and prints combined totals without duplicate charges. Cross-customer allocation needs approved accounting rule and API. Tax treatment of adjustments, discount order and rounding must match client-approved policy.

### A15 — Day-end checklist and cash reconciliation

**FR48, FR55–FR59, FR61, FR63; NFR12; BR35–BR36, BR42.**

- Day list/status: business date, open/closed, opening cash float in LKR, expected cash, counted cash, difference, outstanding tasks and approver/time. Open/initiate day with authorized `CLOSE_DAY` permission and valid business date, opening float and hotel-agreed checklist. Distinguish current live business day and latest closed date. Do not invent mandatory hotel accounting checklist labels; examples to validate include receipts reviewed, outstanding orders carried forward, cash counted and discrepancies resolved.
- Reconciliation screen: opening float + settled cash receipts (and approved accounting corrections if supported) = server-computed expected cash. List payment categories separately (cash/card/bank/city ledger); city ledger and card/bank receipts are not drawer cash. Enter counted cash LKR and view difference. Each checklist task displays completed/not complete, completing actor/time and required evidence if policy. Confirm tasks individually and highlight unfinished ones.
- Final review and **Close business day** action requires all tasks complete, reconciled cash and Admin grant. Confirm business date and irreversible lock effect before submission. On success show closed record, approver/time and Report link. While pending show “Closing, please wait”; on failure reload authoritative state, preserve prior records, and do not display closed until server confirms atomic completion. After closure, show read-only locked day and reject all backdated writes. Adjustments on later open days require audit.

### A16 — Reports and custom report builder

**FR55–FR59; NFR03, NFR20; BR42.**

- Report library with Completed Laundry, Cancelled Bills, Discount Report, Damaged Item Log, Order Volume & Turnaround, Billing Summary and authorized invoices/payments views. Display cutoff banner “Data through [last completed day-end]”, selectable from/to dates and server time zone. Disable or explicitly adjust dates after cutoff. If no day has closed, guide Admin to day-end.
- Standard report details: consistent title, date range, active filters, summary, data table, result count, sort and pagination. Completed laundry shows order ref/type/source, completion, turnaround and late flag; cancelled bills show ref, adjustment/reason/date; discounts show type/amount/reason; damage shows item/order/issue note/date and permission-gated evidence link. Volume/turnaround reports group by category and QR/staff source, show average and outliers/late counts; billing summary separates gross charges, adjustments, tax, net, settled receipts/open credit and outstanding where relevant. Display LKR and explicit calculation labels.
- Custom report builder: select permitted dataset, columns, filters and date range, preview table, Run report, Export Excel. Validate columns/filters against allowlist and permissions, support empty results, clear filters and error state. Include an outlier filter or detail view consistent with the agreed definition. No raw SQL input or unrestricted private payment references/photos.
- Export Excel preserves the exact filtered rows and selected columns displayed, with report title/range/cutoff metadata. For reports up to three months, show progress and target completion under ten seconds. Longer ranges run as background exports with job status, completed download and failure retry; API support is required. Preserve filter selections when returning from a drill-down. Do not expose data from unclosed dates through alternate reports/exports.

### A17 — Notification delivery monitor and channel configuration

**FR05, FR17, FR22, FR51–FR54; NFR11; BR39–BR41.**

- Delivery monitor: filters event/recipient type/channel/status/date, order/invoice reference, masked destination, queued/sent timestamps, attempt count, error summary, retry due and undelivered attention status. Separate in-app staff notification from customer WhatsApp/email and tracking-link SMS delivery. Click source order/invoice when authorized.
- Required customer triggers: Request verified (Received), Washing/processing started, Invoice generated, Ready and applicable out-for-delivery/delivered/collected events under the agreed workflow. Do not skip events. Out for delivery can be a notification/handoff event with no extra order lifecycle state. Non-billable internal orders generate operational alerts only. Queue and delivery events are distinct; never treat “queued” as delivered.
- Show automatic retry, at least once within five minutes, and failed-after-retry attention for staff follow-up. Mask sensitive provider errors. If manual retry/resend is approved and supported, require permission/reason and deduplicate against existing successful delivery. Display contact/channel configuration issues and the approved default/fallback channel; correct customer preference through A06/A07. Corporate invoice access links are sent to registered email regardless of general message preference. Settings show provider state and configuration requirement with no secrets on screen.

### A18 — Read-only audit and evidence review

**FR27, FR40, FR49, FR62, FR63; NFR06, NFR19, NFR20.**

- Search by entity/reference, action, staff/system/customer actor, date range and category. Results show timestamp, actor identity/role where authorized, action, entity and reference, safe summary. Open detail with recorded before/after values or linked adjustment/count correction/status event, reason and permitted evidence. Differentiate automated events from staff actions. Never expose passwords, tokens, provider secrets or full payment references unnecessarily.
- Audit rows and related historic records remain read-only for every role. No edit/delete controls, including for Admin. Drill-down to current order/invoice/configuration may show that record with its own authorized actions, while evidence/history remains immutable. Support querying at least one year of order/invoice/payment/audit history. An audit query/export, if offered, must have explicit role scope and preserve read-only nature.

## 10. Permission and action design matrix

The role and permission rules must be enforced by the server on every request. Menus and buttons reflect those rules and improve usability. Any mismatch between a proposed action and current implementation is a dependency to resolve before release.

| Action | Roles / additional scope | Screen |
|---|---|---|
| Submit customer QR order | Valid room QR and active stay, or valid counter QR and walk-in/corporate identity | Q01–Q04 |
| View/cancel guest order | Current stay code + room QR; cancellation only Requested | G01–G02 |
| Walk-in/corporate secure view | Valid order token or registered-email invoice link scoped to authorized account | W01, K01–K02 |
| Guest proxy submission | Active room boy, assigned active stay | R02 |
| Counter submission | Active cashier, valid customer/account; Internal has no customer | C02–C03, C09 |
| Physical intake/evidence upload | Appropriate assigned room boy or authorized receiving cashier/handler | V01, R03, C03 |
| Assign laundry staff | Admin, active eligible laundry staff; valid order state | A02 |
| Processing stage changes | Assigned active laundry staff, valid next transition | L02 |
| View damage photo | Assigned intake/processing staff, Admin | V01, L03, A02, A18 |
| Mark free return | Assigned processing staff or Admin, explicit `APPLY_DISCOUNTS`, allowed state | L02 |
| Handoff | Responsible room boy or cashier; complete final count and allowed financial workflow | R04, C04–C06, C09 |
| Folio posting and corporate settlement | Authorized cashier/Admin | C07–C08 |
| Apply discounts | Authorized cashier/Admin with `APPLY_DISCOUNTS`; creation of coupons restricted to Admin with grant | C05, C08, A14 |
| Issue/change invoice adjustment | Admin with `ADJUST_INVOICES`, approved accounting rules | A14 |
| Approve high value | Admin with `APPROVE_HIGH_VALUE_ORDER`; requester cannot self-approve by role alone | C10, A12 |
| Duplicate override | Admin, reason and audited action | A12 |
| Manage rooms/stays/staff/accounts | Admin, appropriate entity scope | A03–A04, A07 |
| Generate/deactivate/regenerate QR | Admin with `MANAGE_QR` | A05 |
| Maintain catalog | Admin; price, tier surcharge and tax changes require `EDIT_PRICES` in current API | A08–A11 |
| Generate corporate invoice | Admin, valid configured cycle and billing prerequisites | A13 |
| Day-end close | Admin with `CLOSE_DAY`, completed checklist and reconciled cash | A15 |
| Reports, audit and configuration | Admin, read scope and explicit sensitive-action permissions where applicable | A11, A16–A18 |

## 11. Figma handoff requirements (UX only)

### 11.1 Reusable interaction patterns to design

Use a shared pattern where appropriate across customer web, staff web and Android, adapting density and navigation to each surface. These are screen behavior specifications; colours, typography family, icons, photography and final visual styling will be decided in the design system stage.

| Pattern | Required design behavior |
|---|---|
| Staff desktop shell | Grouped sidebar, current role and account, contextual page title, accessible notifications and breadcrumb/back to prior filtered list. Tablet layout collapses navigation without hiding critical actions. |
| Android shell | Compact task navigation (Requests, New Request, Delivery; Notifications/account reachable), thumb-reachable primary action, retained list position when returning from details. |
| Customer mobile shell | Lightweight branded header, progress and back navigation, compact assistance link, sticky review/confirm action above safe-area/keyboard. Direct QR deep links work independently of homepage. No login promotion within the QR flow. |
| Order card/table row | Reference, category, current status, item count, responsible party where permitted, timing, next action. Desktop column headers and mobile stacked labels. |
| Status timeline and condition indicators | Text labels plus icon/colour, current and completed states, event time, overdue/approval/issue condition separately. State names reflect backend meanings. |
| Item editor and verification line | Item/service labels, numeric quantity controls, declared/verified pair, difference and explanation, handling note, issue status and expandable evidence panel. Keyboard numeric editing for bulk orders. |
| Forms and search | Persistent field labels, required/optional legend, inline error and helpful examples (international mobile, company email, LKR). Preserve valid inputs, show empty/multiple match states. |
| Dialog or bottom sheet | One clear consequential decision, record reference, impact, required reason, confirm/cancel, progress, server outcome. Escape/back closes safe drafts only. Focus returns to initiating control. |
| Financial summary | Right-aligned/tabular LKR amounts, consistent precision, estimates labelled, original/adjustments/payable/settled/outstanding distinguished; method-specific reference inputs and mismatch warning. |
| Table and export | Visible headers, filters, search, result count, sort, empty/error/long-loading states, pagination for large lists and export matching filter scope. |
| Print layout | Hotel identity and reference, date/time, item/service/tier/counts, authorized LKR rates and breakdown, payment/folio/credit summary. QR print and bill print are separate variants. Avoid printing raw sensitive tokens outside the QR payload, full payment credentials or photo evidence on customer invoices. |
| Evidence uploader | Capture/select, accessible image description/issue note, thumbnail, retry/remove before submission, loading/error, server-confirmed attachment. Source photos remain restricted after save. |

### 11.2 Layout and accessibility acceptance for wireframes

- Start with customer widths 360, 390 and 428 CSS px; evaluate staff phone at 360 and 390, tablet portrait/landscape around 768–1024, and desktop around 1280–1440. These are proposed design frames, not limits on supported widths. No horizontal overflow on essential customer form controls. Desktop tables can use accessible horizontal scrolling for optional wide columns, with essential data and actions preserved.
- Customer form text at least 14 px as NFR18, with 4.5:1 text contrast. Prefer body/control text comfortably readable around 16 px, keyboard focus indicators, semantic headings and labels, visible error text and status announcements. Do not rely on colour alone. Use accessible tap targets, proposed 44 × 44 CSS px or larger for primary mobile controls; keep adjacent controls distinct. Verify actual contrast after theme selection.
- Use concise consistent language: Request submitted, Items verified, In processing, Ready, Delivered/Collected, Cancelled. Avoid database field names and unexplained terms. Explain “folio” as “charged to your hotel bill”, and “city ledger” as account credit/receivable where appropriate.
- Support large quantities, long company names, international mobile numbers, currency amounts in LKR, multi-line handling notes, missing image, disabled action and empty/large record lists. Test font scaling/zoom, keyboard-only navigation, screen reader labels, and touch-only counter/room boy workflows. Keep date/time in Asia/Colombo and show absolute due time alongside elapsed duration.
- Use real workflow data examples in Figma with fictional/synthetic identities and deliberately labelled sample values. Never put actual customer records, live QR tokens, registered corporate email links or sensitive payment details into design files.

### 11.3 Figma frame checklist

Name pages/sections by role and frames by the IDs in this specification. Create baseline wireframes and variants for the critical interaction states. A route is not necessarily a separate full screen when modal or inline interaction is clearer.

| Figma page | Frames to prepare | Key variants |
|---|---|---|
| Shared patterns | S01–S04, V01, shared cards, forms, buttons, date/amount fields, tables, dialogs | Loading/empty/error/success, expired session, permission denied, count mismatch, damaged/missing item, upload failure |
| Customer QR | Q01–Q04, guest/walk-in/corporate variants | Valid/invalid QR, active stay, account mismatch, duplicate guest request, missing rate, tier selection, success/uncertain submission |
| Hotel guest | G01–G02 | Stay access denied, current vs past orders, pending cancellation, post-checkout |
| Walk-in | W01, QR confirmation variant | Awaiting physical items, Received, Ready, Collected, invalid tracking link |
| Corporate client | K01–K02 | Empty/orders/history/invoice details, open/part-paid/settled, expired link |
| Room boy Android | R01–R04 | Oldest-first, assigned/empty, create proxy, guest duplicate, count/evidence verification, delivery blocked, folio pending |
| Cashier | C01–C11 | Search existing QR/new customer, corporate selection, ready collection, split payment, invalid reference/coupon, approvals, folio pending, internal, receipt/print |
| Laundry staff | L01–L04 | Assigned/empty, overdue, issue unresolved/resolved, start/ready action, free return, handoff count |
| Admin | A01–A18 | Exception queue, new/edit/deactivate accounts, QR rotate/revoke, stay checkout blocked, effective price history, high-value approval, corporate period run, reconciliation mismatch/locked day, reports/export, failed notification, immutable audit |

Canonical screen groups = 4 shared staff screens, 1 verification workflow, 4 shared customer ordering screens, 5 customer-specific screens, 4 room boy screens, 11 cashier screens, 4 laundry processing screens and 18 Admin screens (51 total). Variants and reusable components expand the Figma frame count; they do not require 51 distinct codebases or divergent workflows.

## 12. Implementation dependencies and product decisions to confirm

The following items were identified by comparing the planned UX with the SRS, the approved architecture and the current API controllers/schemas. They are recorded here so prototype screens can be designed now, while production functionality is enabled only when its dependencies are satisfied. Existing APIs already cover core order submission, intake and processing, staff administration, pricing, guest stays, handoff, settlement, day-end and basic reports. A screen-level specification cannot by itself establish backend or infrastructure compliance.

| Area | Current support / gap | Requirement for production UX | Affected screens/requirements |
|---|---|---|---|
| QR resolution and pricing estimate | Public catalog and submit APIs exist, but no dedicated public QR resolution/preflight, active-stay display, or scoped price quote endpoint was found. Corporate contract rates must not be exposed based on typed email alone. | Resolve opaque QR kind and valid room/stay, return safe ordering context/eligible catalog; provide scoped server calculation before review and refreshed total on submission. Validate corporate account privately. | Q01–Q04, FR01–FR04, FR08, FR39–FR41 |
| Assigned room lookup and navigation | `GET /hotel/rooms` and `/hotel/stays/active` require Admin. Room boy submission uses a stay ID; existing intake queue does not supply all room/identity display details. | Assigned-only active rooms/stays and order detail/read model for Android, safe status/history and room/stay identity. | R01–R04, FR09, FR13, FR60 |
| Counter lookup and central dashboard | Intake queue supports status filtering; customer list and corporate accounts list are Admin-only. No combined reference/mobile/company search or central live dashboard endpoint found. Queue projections omit some lookup, identity, assignment and invoice detail fields. | Role-scoped search/read projections and pagination, efficient live queue, ready/approval filters, correlated staff notifications. Extend read-only lookup for cashier without granting Admin privileges. | C01–C04, A01–A02, FR05, FR13, FR16, FR30, FR33, FR60 |
| Customer and staff handling notes / new lines | Catalog has item-level handling note. Current submit schemas contain only itemType, serviceType and quantity per line. Intake verifies existing declared lines and does not provide a new-line endpoint; photo upload is for Requested intake. | Customer-specific optional special-handling capture and staff display; audited additional item/service-line intake or explicit resolution procedure; processing-time issue logging/evidence through authorized API. Keep declared list and pricing snapshot intact. | Q02–Q03, R02–R03, V01, C03, L03, FR26–FR29, NFR13 |
| Guest confirmation, history and cancel | Guest history/cancel uses room QR + stay code, as architecture requires. Current customer view DTOs may need expanded status/invoice summary projection; cancellation notification must be verified. | Stay-scoped timeline, final folio summary, meaningful cancel result/notification, previous occupant/access-code revocation cases. | G01–G02, FR11–FR12, FR51, NFR07 |
| Walk-in tracking and notification delivery | Tracking token and link generation supported when configured; WhatsApp/email worker exists. SMS endpoint/provider and guaranteed delivery/fallback require release verification. | Deliver secure link via approved WhatsApp/SMS path, address no email/mobile preference contact cases, recover invalid links without disclosing private data. | Q04, W01, A17, FR17, FR52–FR54 |
| Corporate secure history | `POST /corporate/invoices/view` and `/history` provide link-scoped data; existing history is a limited recent list and the view targets the originating token invoice. | Support account-scoped selection of other period invoices/order history through a valid secure link, pagination/retention and authorized link recovery. Corporate invoice access remains read-only. | K01–K02, FR24, NFR07, NFR20 |
| Official catalogue and tiers | Configurable catalog, prices and tax exist. SRS requires five services and Normal 24h / Express 12h / Fast 4h; existing/provisional configured catalog values must be checked against client-approved list. | Supply approved garment list, service descriptions, all rate combinations, tier surcharges, billing tax rate and approval threshold. Verify effective dates and unavailable combinations before customer pages are enabled. | Q02–Q03, A08–A11, FR35–FR42, FR50 |
| Ready bill display | Ready action returns calculated price preview from verified quantities and frozen prices; final tax is selected at handoff/invoice. No measured two-second end-to-end guarantee has been established. | Show complete server calculation/labelled estimate promptly at Ready, including applicable current tax estimate where required, and final snapshot at handoff. Measure NFR01. | R04, C04–C05, L02, FR41, FR50, NFR01 |
| Accounting rules, city ledger, split and print | Walk-in split cash/card/bank collection and discounts implemented. Corporate credit/open city ledger model and settlement exist. Two-customer invoice allocation, general walk-in credit policy, post-payment cash refunds/reversals and actual printable invoice/consolidated output need approved rules/support. Existing consolidated endpoint returns a same-customer/stay statement over issued invoices; it does not produce a new invoice over unbilled orders. | Confirm city ledger eligibility and how it settles vs. transfers, tax/discount/rounding order, allocation and refund procedures; implement authorized split/reconciliation and non-duplicating consolidated invoice/print as applicable. Treat optional FR45/FR47 fully in Figma, enable only approved variants. | C05, C08, C11, A14, FR43–FR49, NFR21 |
| High-value approval and administration | Threshold, request/approve and duplicate override writes exist; no dedicated pending approval list, setting read or rejection/approval task projection found. | Build scoped approval/exception list and detail, current threshold/read status, safe resume action and agreed return/decline policy. Audit approved amount and reapproval on change. | C10, A11–A12, FR10, FR42, FR63 |
| Hotel folio integration | Accepted architecture implements staff-maintained active stay and manual folio posting; automatic hotel API contract unavailable. | Use manual posting flow with pending/posted/error states today. Confirm PMS interface, references and checkout event before automatic posting; validate end-to-end stay isolation. | A04, C07, R04, SRS scope p. 8, FR08, FR34 |
| QR directory and print | Generation/rotation and deactivation writes exist. Stored token hashes cannot recreate an existing raw QR. No standalone QR listing/preview/print endpoint found. | Provide metadata list and safe print/download immediately from issued token; agreed replacement workflow for lost prints. Verify token-only payload and immediate revocation. | A05, FR02, FR07, NFR08 |
| Corporate invoicing and directories | Corporate account edits, rate changes, collection, completed-period issuance and settlement exist. Comprehensive invoice list, preflight/period preview, periodic generation scheduler and searchable read model for authorized staff need support. | Billing cycle processing/approved manual equivalent, safe preview and current invoice listing and links, credit terms and due date, exact source allocation. | A07, A13, C08, FR19–FR24 |
| Customer preferences and default | Admin preference updates are supported; current submit DTOs lack public preference/handling fields. Worker chooses available contact/channel, corporate invoice email is separate. | Safe preference capture/update from authorized scope, admin setting for default, approved WhatsApp/email fallback and notification monitoring. | Q03, A06–A07, A17, FR22, FR54 |
| Customer event delivery monitoring | In-app notification list/acknowledgement and overdue list exist. Worker has attempts/delivery state; full Admin delivery log query, out-for-delivery/guest-cancel trigger completeness and manual follow-up/retry policy need verification. | Implement read monitor and missed-trigger checks; automatic retry at least once within five minutes, flagged undelivered and fallback as appropriate. Ensure receipt, processing, invoice, ready and delivery/collection events appear. | S02, A17, FR05, FR51–FR54, NFR11 |
| Reports and audit | Standard/custom Excel reports and append-only audit writes exist. Reports use a cutoff; long background exports, detailed outlier view, general audit query and comprehensive order/customer/history pagination need support. | Add filtered report/exports parity checks, permitted background export for >3 months, audit read-only query and retention test. Keep live operations distinct from closed-day reports. | A16, A18, FR55–FR59, FR63, NFR03, NFR19–NFR20 |
| Day-end list and posting controls | Open/detail/task/close endpoints exist, including atomic close. A list/date lookup and live blocker read model are needed for navigation. | Date-scoped retrieval, reconciliation evidence and all approved outstanding-task blockers; verify no backdating and interrupted close recovery. | A15, FR48, NFR12 |
| Staff and evidence controls | Role/permission enforcement and protected photo storage implemented; some required read views, grant histories, processing-time issue additions and immediate revocation cases need verification. | Consistent per-role/assignment read contracts, active-user checks, staff role/permission changes visible after refresh/revalidation, private media fetches. | S01–S04, A03, V01, L03, A18, FR60–FR64, NFR04–NFR06 |
| Deployment quality/security | SRS performance, availability, encryption at rest/in transit, protected token handling, anti-abuse, retention and scaling are production engineering requirements. Local tests cannot verify deployment configuration. | Configure HTTPS, encryption and key management, storage/network/access controls, monitoring, load/retention and multi-user tests; prove the NFR criteria in Section 14. No secrets in Figma or client. | All screens and NFR01–NFR21 |

### Decisions to take into the UX review

1. Confirm the hotel-facing brand spelling, approved assistance wording, the real garment/service list and service descriptions; verify official Normal/Express/Fast durations or sign off any SRS amendment.
2. Confirm how room boys are assigned, how exceptions/reassignment work, cashier guest responsibilities and who receives the “on-duty cashier” alert. No new housekeeping role assumed by this design.
3. Confirm whether guest special handling is a free-text note, fixed flags or both, and how approval/accountability for additional physical item lines and processing-time damage works.
4. Confirm whether a customer-specific notification preference may be set during QR entry or only via staff or a secure view. Confirm SMS tracking delivery, default/fallback policy and corporate email verification at submission (an open SRS assumption).
5. Confirm hotel checkout integration, cash float checklist, city-ledger eligibility, tax/surcharge/discount/rounding policy, optional cross-customer split and refund/reversal process. No speculative rate or PMS endpoint is required for wireframes.
6. Confirm what counts as a tap/screen under NFR14 for bulk intake, and how the 99% operating-hours uptime measurement window is defined. The SRS's approximate downtime example and stated percentage need a precise hotel operating-hour denominator.

## 13. Functional requirements traceability (all 65)

Priority uses the SRS's original MoSCoW classification (M = Must, S = Should, C = Could). Every row has a screen or multi-screen flow and an observable acceptance condition, including requirements whose fulfillment also needs API, worker, integration or deployment verification. References are the screen IDs above. The SRS is the governing source if wording differs.

| SRS ID | Priority | Screen(s) | UX / system acceptance condition |
|---|---|---|---|
| FR01 | M | Q01–Q04 | All three paying types can submit from the correct QR with at least one garment, service per line and tier. |
| FR02 | M | Q01, A05 | Each room has its own active QR; one general counter QR presents only walk-in/corporate. |
| FR03 | M | Q01, C02, R02 | Room/stay, name+mobile, or registered corporate email identifies the appropriate customer without password. |
| FR04 | M | Q01, C02, A07 | Unmatched/inactive company email blocks corporate order and directs customer to cashier/Admin. |
| FR05 | M | Q04, S02, R01, R02, C01, A01 | QR and guest proxy submission create central record and responsible room boy/on-duty cashier alert together. |
| FR06 | S | Q04 | Immediate receipt includes reference, declared items, selected tier and turnaround estimate. |
| FR07 | S | A05, Q01, A18 | Authorized Admin generates, prints, deactivates and regenerates QR; old scans rejected and actions logged. |
| FR08 | M | Q01, A04, R02 | Active validated room/stay required; checked-out or inactive room requests rejected. |
| FR09 | M | R01–R03 | Assigned room boy can submit guest proxy request on Android; staff submitter recorded. |
| FR10 | S | Q03, G01–G02, R02, A12 | Unresolved stay duplicate blocked and existing order shown only in valid scope; authorized override with reason audited. |
| FR11 | S | G01–G02 | Guest sees all own current-stay orders and status via QR and stay code without account. |
| FR12 | S | G02 | Cancel visible/accepted only for Requested; confirmation/notification and concurrent status check. |
| FR13 | M | R01, R03 | Role-scoped queue defaults oldest-first, with room, item count/list and elapsed time. |
| FR14 | M | C02–C03, V01 | Cashier enters required walk-in identity, item list, service and tier; verification precedes processing. |
| FR15 | S | Q01–Q04, W01, C01 | Advance notice remains Requested until arrival/physical verification; no booking slot. |
| FR16 | S | C02, A06 | Normalized mobile reuses single walk-in customer record without password. |
| FR17 | S | Q04, W01, A17 | Non-sequential secure tracking link delivered via WhatsApp/SMS; only that order available without login. |
| FR18 | M | Q01–Q04, C01–C03, C06 | Corporate QR and cashier-assisted orders are linked to registered account and separate category. |
| FR19 | M | C02, A07 | Distinct list of corporate accounts with authorized search and status. |
| FR20 | M | A07, A10, C06, K02 | Per-company item/service rate configuration applies to that account only, with effective-dated history. |
| FR21 | M | A13, C06, C08, K01–K02 | Daily/monthly period billing at contract rates and credit terms; correct due date and no double-billed order. |
| FR22 | C | A07, A17 | Configurable corporate WhatsApp/email preference used for status messages; secure invoice links go to registered email. |
| FR23 | M | A07, Q01, C02 | Only Admin can provision/edit/deactivate account, contract rates, credit terms and preference; no self-registration. |
| FR24 | S | K01–K02 | Secure email link opens read-only invoice/order history for authorized registered company only. |
| FR25 | M | V01, R03, C03, C09 | Mandatory physical condition and quantity verification before any order enters processing. |
| FR26 | M | V01, R03, C03, A18 | QR declared and physical counts shown together; correction reason/actor/time logged; verified list determines bill. |
| FR27 | M | V01, L03, A02, A18 | Damage/stain requires attached photo before advance; evidence accessible only to authorized assigned staff/Admin. |
| FR28 | M | V01, L03, A12 | Mandatory note on damaged/missing item; unresolved flag blocks Ready until resolved/acknowledged under policy. |
| FR29 | S | Q02, V01, L02, A08 | Handling note/alert attached to specific item type; appropriate item-level special handling visible during processing. |
| FR30 | M | L01, A02 | Assigned laundry staff see only their assigned work, filterable by status. |
| FR31 | M | V01, L02, R04, C04 | Forward sequential transitions only; no status jump or reversal. |
| FR32 | M | L01–L03, A02, S04 | Only currently assigned authorized processor updates processing stage; cross-assignment request rejected. |
| FR33 | S | R01, C01, L01, A01–A02, S02 | Automatic deadline/elapsed breach flags and Admin alerts from configured tier; status remains accurate. |
| FR34 | M | R04, C04–C06, C09, L04 | Final verified vs. actual count check before Delivered/Collected; bill/folio/account outcome recorded as applicable. |
| FR35 | M | Q02, C03, R02, A09 | Normal 24h, Express 12h, Fast 4h/same-day with independently configured surcharge, selected before submission. |
| FR36 | M | Q02, C03, A08–A10 | Five specified service types selectable per item and combinable with any tier; appropriate prices selected. |
| FR37 | S | L02, R04, C05 | Authorized return-without-charge line remains on order, contributes LKR 0 to bill, reason captured. |
| FR38 | M | A08 | Authorized Admin can add/edit available garment and service types; active/deactivated controls preserve history. |
| FR39 | M | A10, Q02, C03, K02 | Separate price scopes by customer type, service and corporate client; correct applicable rate. |
| FR40 | M | A09–A10, A18, C05 | Effective price/tier changes affect only later submissions; prior order price/surcharge snapshots remain immutable and logged. |
| FR41 | M | Q02–Q03, R04, C05, C06, A13 | Automated LKR amount using verified quantities, frozen prices, service/tier and current billing tax; calculated by server. |
| FR42 | S | C10, A11–A12, R04, C05, A13 | Amount over configured threshold holds billing; authorized review of current amount releases it; alert Admin. |
| FR43 | M | C05, C07–C08, A13–A15 | Cash, card, bank transfer and approved city ledger recorded in correct workflow, all in LKR, with credit separate from cash. |
| FR44 | M | C05, C08 | Card last four digits and bank reference conditionally mandatory; server rejects missing references. |
| FR45 | C | C05, C11, A14 | Split by method and two customers reconcile exactly to original source totals; approved allocation creates no duplicate charges. |
| FR46 | S | C05, C08, A14 | Valid unused coupon or authorized manual discount with mandatory reason; recalculated payable and logged adjustment. |
| FR47 | C | C11, A14 | Printable consolidated bill contains eligible orders of exactly one customer (same stay for guest) with source references and no duplicate billing. |
| FR48 | M | A15 | Manual checklist, float/expected/counted cash, reconciliation and Admin authorization; lock successful day, reject backdated transactions. |
| FR49 | M | C08, A14, K02, A18 | Cancellation/discount/price-change entries linked to original invoice; original unchanged, authorization and reason logged. |
| FR50 | M | A11, C05, R04, A13 | Admin sets effective tax rate; final invoices store rate active at billing, with existing invoice snapshots unchanged. |
| FR51 | M | Q04, G02, W01, K02, S02, V01, L02, A17 | Required receipt, washing-start, invoice-generation and Ready/delivery/collection triggers occur, no missing event, relevant channel/recipient. |
| FR52 | M | Q03, A06–A07, A17 | Deliver status notifications through WhatsApp/email configured with approved providers and fallback. |
| FR53 | S | A17, S02 | Failure logged, automatic retry at least once, undelivered outcome flagged for follow-up. |
| FR54 | C | Q03, A06–A07, A17 | Per-customer preference or system default applies to future updates safely across customer types. |
| FR55 | S | A16 | Order volume and average/outlier turnaround grouped by customer type and source; show late detail under cutoff. |
| FR56 | S | A16 | LKR billing summary for valid selectable date range, including separate receipt/credit/adjustment figures. |
| FR57 | S | A16 | Completed Laundry, Cancelled Bills, Discount Report and Damaged Item Log available as of most recent closed day. |
| FR58 | C | A16 | Admin selects permitted dataset, columns, filters and dates; runs ad-hoc report without developer assistance. |
| FR59 | S | A16 | Excel export for every report preserves displayed selected columns, filtered rows and cutoff metadata. |
| FR60 | M | S01–S04, A03, role workspaces | Navigation, data and actions restricted by server-authorized role, scope, assignment and permission; direct route/API tests fail safely. |
| FR61 | M | A03, A05, A09–A12, A14–A15, C05, L02 | Sensitive actions require explicit active grant in addition to authorized role; revoked grants immediately prevent action. |
| FR62 | M | A03 | Only Admin creates/modifies/deactivates/reactivates staff; accounts lose access immediately on deactivation, history retained. |
| FR63 | M | A18, V01, all mutation flows | Timestamp, actor and action linked to every status/billing/account change; no edit/delete for any role. |
| FR64 | M | S01–S03 | Valid password-based staff login leads to role-scoped workspace; staff unauthorized requests rejected. |
| FR65 | M | Q01–Q04, G01, W01, K01, R02, C02, A04, A06–A07 | Customer QR/staff-assisted identification by stay, normalized mobile or registered email with no password account; staff alone authenticate. |

## 14. Non-functional requirements traceability (all 21)

NFRs require both design behavior and measurable implementation validation. The testing column defines the evidence needed before declaring the requirement fulfilled. The original priority remains visible. Test on approved representative deployment, devices, browsers, data and operating conditions; no result is assumed based on this document.

| SRS ID | Priority | Requirement and target | UX response / responsibility | Acceptance evidence |
|---|---|---|---|---|
| NFR01 | M | Bill calculates and displays within **2 seconds** of Ready status | L02, R04, C04–C05: trigger server price preview immediately with a loading state and display estimate/final distinction. API/UI performance. | Time from successful transition to visible bill; verify representative item counts, correct pricing, tax estimate/active snapshot and 2-second target. |
| NFR02 | S | QR and status pages load within **3 seconds**, up to 50 concurrent users | Q01–Q04, G02, W01, K01: compact forms and data, lightweight responsive loads and retry. UI/API/load test. | Test all three QR variants and tracking/status on representative mobile network with 50 simultaneous users; verify time to usable view within 3 seconds. |
| NFR03 | C | Reports up to three months within **10 seconds**; longer ranges background exports | A16: report progress, explicit queued background job, completion/download/failure feedback, retained filters. Reporting/API workers. | Time representative three-month data reports (≤10 s); request longer job, verify nonblocking UI and correct eventually downloadable export. |
| NFR04 | M | Server-side role and permission enforcement on every request | All staff routes, V01, S04, A03: scoped data and actions, safe access-denied feedback. API authorization. | Test direct requests with each role, altered IDs, revoked grants, deactivated user, unassigned staff and unauthorized customer tokens. UI-hidden action still rejected server-side. |
| NFR05 | M | Customer, billing and payment data encrypted in transit and at rest, never stored in plain text | Forms, C05/C08, A06/A07/A14/A18: show minimum necessary fields, masked references, no full card data. Infrastructure/data encryption and key management. | Verify HTTPS and secure storage/key configuration, protection of DB/object storage/backups and sensitive fields, inspect logs/export access for exposure. UI masking is insufficient proof. |
| NFR06 | S | Damage/stain photos only accessible to assigned staff and Admin | V01, L03, A02, A18: restricted photo viewer and safe inaccessible state. API/private object storage. | Assigned intake/processor/Admin access succeeds; unrelated staff, customer, expired session and direct unauthenticated URL fail. Check restricted storage and cache headers. |
| NFR07 | M | Non-sequential hard-to-guess customer tracking/access tokens, isolated orders and invoices | G01–G02, W01, K01–K02: secure QR/stay code or token context, no public identity enumeration. API/token storage. | Verify no sequential identifiers authorize view, previous/current stay isolation, independent walk-in tokens, account-scoped invoice history, expiry/revocation and denial of other customer data. |
| NFR08 | M | QR encodes only opaque token/URL; regenerated/deactivated old code immediately invalid | A05, Q01: safe generation, print, warning and invalid state. Token handling/API. | Decode printed QR, check no readable room/customer/rate payload. Revoke/rotate, scan old and replacement immediately; old rejected, new works. |
| NFR09 | S | Limit repeated QR submissions per device/mobile in a short interval (e.g. 5 in 10 minutes) | Q01–Q04, S04: disable duplicate click, explain throttling and retry. Backend abuse control. | Attempt repeated QR requests across devices/mobile identity under agreed threshold/time window. Reject excessive submissions, protect normal customer flow; confirm device/mobile-aware limits rather than only UI debounce. |
| NFR10 | S | 99% uptime during operating hours, measured monthly (SRS approximate downtime example stated separately) | S04: outage/retry and safe uncertainty state. Hosting, monitoring, operations. | Define operating-hour denominator and measurement; monthly uptime report meets 99% target; test recovery path and avoid false saved status during outage. |
| NFR11 | S | Failed notification retried once within 5 minutes; repeated failure logged and flagged | A17, S02: queued/sent/retrying/undelivered statuses and follow-up. Worker/provider monitoring. | Force provider failure, observe retry timestamp within 5 min, then undelivered status and visible staff follow-up; prove success path and deduplication. |
| NFR12 | M | Atomic day-end, interrupted close rolls back to pre-close state | A15, S04: confirmation, pending state, refresh authoritative result, immutable closed records. DB transaction. | Interrupt close mid-transaction and simulate duplicate/concurrent close; either full close or original intact, no partial lock/payment changes; retry safe. |
| NFR13 | M | QR order ≤7 steps, no password/account | Q01–Q04: scan, identify, items, service/tier, special handling, review and confirm; combine related steps. UX/UI. | Usability test each customer type; count seven logical steps or fewer, demonstrate no separate registration/booking step and optional handling inline. |
| NFR14 | S | Mobile/tablet item verification/order entry ≤4 taps/screens, usable one-handed | R02–R03, V01, C03, Q02: at most four navigation stages, inline quantity editor and evidence sheet, reachable confirm. UX validation. | Record screen transitions and taps on representative simple and discrepancy/bulk tasks, observe one-handed use. Confirm interpretation of SRS's taps/screens target with client, since typing/count changes and camera actions are physical subactions. |
| NFR15 | S | QR opens standard browser from camera scan on current Android and iOS, no install | Q01 deep links, responsive customer shell, no app-store or staff login redirect. Deployment/browser QA. | Scan actual printed room/counter QR using platform cameras and default browsers; complete customer journey without app installation. |
| NFR16 | C | New corporate clients via Admin config only; up to 10,000 orders/month without architectural rework | A07, A10, A13, C01/L01/A16: data-driven account onboarding, paginated/filterable lists. API/DB capacity planning. | Add a new account/rates/credit cycle without deployment/code change; run representative 10,000-order-month workload and verify operations/report performance. |
| NFR17 | S | Modular maintainability across intake, verification, processing, billing, notifications, reporting | Shared components, route modules, role-specific orchestration, centralized API client. Engineering. | Code review and regression tests show changing a single module does not require unrelated screens/modules to be rewritten; preserve shared API contracts. |
| NFR18 | C | Customer-facing forms ≥14px, text contrast 4.5:1, correct 360–428px layout | Q01–Q04, G01–G02, W01, K01–K02: readable responsive forms, accessible labels, clear contrast/error/focus. Design system + UI QA. | Measure actual typography and contrast (WCAG AA target), test 360/390/428 widths, zoom, keyboard/screen reader and failure states. |
| NFR19 | M | Every status, billing, discount, price and account change timestamped, user ID/action, immutable | A18 and all mutation flows: visible history, linked evidence, no edit/delete controls. Append-only DB/API. | Exercise representative changes/failed attempts as required; inspect recorded actor/action/time and linked source; attempted update/delete of immutable audit fails even for Admin. |
| NFR20 | S | ≥1 year retention, fully queryable order/billing/invoice/audit | A02, A14, A16, A18, K01: date filters, pagination and historic records. Storage/retention/API. | Query representative older-than-recent-window records across complete 12 months; verify archival/backup/retention policy permits authorized full retrieval. |
| NFR21 | M | All financial totals server-calculated and validated, client totals never trusted | Q03, C05–C08, C11, A10–A16: show server totals, stale amount conflict and reconfirm. Billing/API and exact decimal persistence. | Alter client amount/tax/split payloads and race concurrent changes; server recalculates/rejects inconsistent values. Verify exact LKR arithmetic, invoice snapshot and source allocation reconciliation. |

## 15. Business rule coverage (all 48)

The following compact cross-reference preserves the SRS's transaction constraints. The referenced screen conditions and FR/NFR acceptance rows establish the user-visible behavior. API and database checks remain mandatory even if the UI prevents an action.

| SRS rules | Required guard | Primary screen(s) |
|---|---|---|
| BR01, BR02 | Exactly one customer category; room QR only for linked guest room, counter only walk-in/corporate. | Q01, A05 |
| BR03 | Requested until physical receipt/verification; cannot process/bill unverified. | Q04, R03, C03, V01 |
| BR04 | Registered Admin-provisioned corporate email match. | Q01, C02, A07 |
| BR05 | Central record and responsible staff alert together. | Q04, S02, R01, R02, C01, A01 |
| BR06 | Physical verified list determines billing; all mismatches logged with actor/time. | V01, C05, A18 |
| BR07 | Admin-managed QR changes take immediate effect. | A05, Q01 |
| BR08 | Checked-in active room/stay required. | Q01, R02, A04 |
| BR09 | No unresolved duplicate guest request unless Admin override. | Q03, R02, A12 |
| BR10 | Guest cancellation only Requested. | G02 |
| BR11, BR12 | Required walk-in name/mobile; unique normalized mobile identity. | Q01, C02, A06 |
| BR13 | Unique non-guessable customer access link. | G01, W01, K01 |
| BR14, BR15 | Corporate order linked to registered company and its own pricing. | C02–C03, A07, A10 |
| BR16, BR17 | Agreed daily/monthly credit terms; only Admin modifies corporate account. | A07, A13, K02 |
| BR18, BR19, BR20 | Mandatory verification; damage/stain evidence; damaged/missing note and required issue resolution before Ready. | V01, L03, A12 |
| BR21, BR22 | Forward sequential lifecycle and assigned processor updates only. | L01–L02, A02 |
| BR23, BR24 | Automatic overdue flag; final physical count after all earlier stages. | R01/R04, C04, L01, A01 |
| BR25, BR26 | Required tier/service; free-return item retained at zero charge. | Q02, A09, L02, C05 |
| BR27, BR28 | Separate rate scope and versioned changes for new submissions only. | A10, A18 |
| BR29, BR30 | Server bill and authorized high-value approval before finalization. | C05, C10, A11–A12 |
| BR31, BR32 | Method-specific mandatory reference; two-customer split exact reconciliation. | C05, C08, C11 |
| BR33, BR34 | Valid unused coupon/manual reason; consolidated bill same customer. | C05, C11, A14 |
| BR35, BR36 | Reconciled checklist, Admin approval and locked business date. | A15 |
| BR37, BR38 | Immutable original invoice and linked authorized adjustments; effective Admin-configured tax at billing. | A11, A14, C05, K02 |
| BR39, BR40, BR41 | All required notifications, automatic retry, preference/default channel. | S02, Q03, A17 |
| BR42 | Standard reports based on last closed day. | A16 |
| BR43, BR44 | Role/permission-limited visibility and sensitive actions. | S01–S04, A03, action matrix |
| BR45, BR46 | Admin-only staff accounts, audit immutable to every role. | A03, A18 |
| BR47, BR48 | Only internal staff authenticate; customer identification without password; staff accounts exclusively Admin-provisioned. | S01, Q01, G01, W01, K01, A03 |

## 16. UX review and validation plan before visual design

Review this specification with a representative of each role (or the hotel's nominated project coordinator where direct access is unavailable). Validate assumptions using task-based wireframes, not personal colour preferences. No final visual design assets are required to test these flows.

| Test scenario | Role / task | Success criteria |
|---|---|---|
| T01 | Guest scans room QR and submits three items using one selected tier, then checks order history. | Unassisted completion in ≤7 logical steps; correct room shown; estimate and physical receipt explained; secure stay code required for history. |
| T02 | Guest attempts duplicate and cancels pending request, then tries after receipt. | Duplicate routes to existing authorized request or assistance; cancellation is available only in Requested; state remains correct during race. |
| T03 | Previous guest scans same room QR after checkout. | Old stay code grants no new-stay history; safe feedback. |
| T04 | Walk-in scan at advance notice and arrival at counter. | No time slot; cashier finds QR by mobile/reference; existing customer reused; tracking identifies correct order. |
| T05 | Company submits with valid/invalid registered email and later opens secure invoice link. | Invalid account blocked; valid account linked; no public invoice access by email alone; only correct company's invoice/history displayed. |
| T06 | Room boy creates proxy and verifies order one-handed with missing/stained item. | Within four navigation stages on mobile; count difference logged, required note/photo, failed upload blocks receipt, no retyping. |
| T07 | Cashier verifies existing QR bulk order and then adds an unexpected physical item. | Declared data retained, verified bill basis correct, added item documented through approved workflow. No duplicate order or customer. |
| T08 | Laundry staff opens assigned queue, processes overdue order and flags issue. | Due time and urgency understood; only assigned order shown; no status skipping; unresolved issue blocks Ready; proper notification and handoff. |
| T09 | Ready walk-in collection with mixed cash/card, invalid reference, discount and zero-value free return. | Correct LKR preview within target; invalid inputs stop completion; split equals payable; free item retained; one recorded receipt/collection; retry safe. |
| T10 | Room boy delivers guest order and Admin attempts checkout before folio posting. | Final counts required, correct folio charge, pending posting blocks checkout; authorized staff confirm and checkout succeeds. |
| T11 | Corporate period billing and subsequent partial/full settlement. | Completed period, all eligible verified orders, correct frozen rates/tax/credit terms, no double issuance, secure email link, balance correct. |
| T12 | Admin reviews high-value approval, then rate/tax change after earlier order. | Original order prices and prior invoices intact; current hold reviewed/reapproved when total changes; grant enforced. |
| T13 | Admin creates garment/service rate, corporate account and staff permissions, rotates QR. | Correct effective scope, no unapproved rate; deactivated user/old QR immediately denied; account changes recorded. |
| T14 | Cashier creates internal linen order and completes collection. | Shared lifecycle, verified counts, non-billable category, no customer/invoice/payment. |
| T15 | Admin reconciles end of day with mismatch, incomplete checklist and simulated interruption. | Close blocked until exact authorized prerequisites; atomic close/reload; closed day rejects backdating; reports respect cutoff. |
| T16 | Admin generates all four standard reports, volume/turnaround, summary and custom export. | Same date/filter/cutoff scope and rows/columns for Excel; outlier detail; long-range background export variant. |
| T17 | Worker notification fails, retries, fails again. | Retry within target; undelivered flagged, masked destination/error, follow-up path visible. |
| T18 | Staff role attempts direct forbidden route, unrelated assigned order, photo, price or audit modification. | Server denies data/action; restricted UI safe; audit cannot be edited. |
| T19 | Authorized staff create optional two-customer split and same-customer consolidated bill. | Approved exact allocation/rounding, no duplicates, distinct customer invoice scope and printable same-customer output. Keep disabled until policy/API ready. |
| T20 | Mobile customer or staff loses connection, expires session or sees stale record while submitting. | Appropriate recovery and preserved allowed draft; no fake success or double payment/order; current authority checked before retry. |

### Completion criteria for UX sign-off

- [ ] Hotel/client confirms the seven role-based journeys and the shared order lifecycle, including Internal laundry and manual folio workflow.
- [ ] Confirm decisions in Section 12 and identify the owner for each remaining API/deployment dependency.
- [ ] Every FR01–FR65 maps to an agreed screen or flow and acceptance condition, including all Could Have variants.
- [ ] Every NFR01–NFR21 has a design or engineering acceptance test owner and target; measure performance and deployment compliance before release.
- [ ] Every business rule BR01–BR48 has an agreed guard and server-side enforcement path.
- [ ] Representative users complete key tasks in wireframes, with observed problems addressed and revised flows retested.
- [ ] Mobile order/verification navigation budgets, accessibility, empty/error/loading states, permissions, financial/QR/print states are approved.
- [ ] Figma page/frame inventory is approved, with shared patterns and role-specific variants linked to requirement IDs.

**Next design deliverable:** a Figma design system (semantic tokens, component variants and responsive foundations) followed by low-fidelity wireframes and clickable task flows using the approved screen IDs. Visual branding and high-fidelity styling can then be selected based on the validated UX.
