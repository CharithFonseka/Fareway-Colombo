# Fareway Laundry Management System

One shared system for hotel guest, walk-in, corporate, and internal laundry.

## Applications

- `apps/api` — NestJS backend and business rules
- `apps/web` — customer QR pages and staff/Admin web screens
- `apps/mobile` — room boy Android app

All applications will use one PostgreSQL database through the API.

## Local setup

Requires Node.js 24 and pnpm 11.25.0.

```powershell
pnpm install
```

## Run the web application

Apply the database migrations and generate the Prisma client from the repository root.

```powershell
pnpm --filter api exec prisma migrate deploy --config prisma7.config.ts
pnpm --filter api exec prisma generate --config prisma7.config.ts
```

Start the API and web application in separate terminals.

```powershell
pnpm --filter api run start:dev
pnpm --filter web run dev
```

The API health endpoint is `http://localhost:3000/health`.

For local development, set `LAUNDRY_PHOTO_LOCAL_DIR` in `apps/api/.env` to an
absolute private directory (for example, the repository's ignored `.local/photos`
directory). The photo API stores and verifies JPEG/PNG evidence through the same
staff authorization and item-specific keys. Production requires configured S3
storage (`LAUNDRY_PHOTO_BUCKET` and applicable provider credentials). If moving
existing development evidence to object storage, preserve the recorded object keys.

Staff sign in at `/staff/login`. Customers begin by scanning a room or counter QR code. Walk-in tracking and corporate invoice links open in the web browser.

## Architecture

See `docs/architecture/decisions.md` for the approved system and business rules.

## Backend verification

From the repository root:

```powershell
pnpm --filter api run lint
pnpm --filter api run test
pnpm --filter api run build
pnpm --filter api run test:e2e
```

The PostgreSQL workflow test is opt-in. Create a fresh database named
`fareway_test_<unique suffix>` and apply all Prisma migrations to it.
Set `TEST_DATABASE_URL` to that database's connection string before running
`test:e2e`. The test creates sample staff, catalog and order records, so use a
dedicated empty test database. Its sample prices and tax rate are test data.

For walk-in tracking links, set `WALK_IN_TRACKING_SECRET` to a separate stable
secret of at least 32 characters and `WALK_IN_TRACKING_VIEW_URL` to the HTTPS
customer tracking page. Keep the secret out of Git. The page reads the token
from the URL fragment and submits it to the walk-in tracking API.

## Web release checks

- Approve the hotel’s prices, surcharge formula, tax rate and high-value approval threshold before using them for live billing.
- Configure the customer-facing HTTPS URLs and verify delivery through the selected email and messaging providers. Check that the links open the correct order or company invoice.
- Verify photo storage and access using the deployed storage configuration. Guest folios use manual posting until the hotel supplies a property-management system integration contract.
- Walk through guest, walk-in, corporate and internal orders with the hotel team, including receipt printing and day-end reconciliation. Cross-customer bill allocation depends on approved accounting rules.

## Frontend API lookups

These endpoints complement the existing order and billing mutation endpoints.

| Endpoint | Access and purpose |
| --- | --- |
| `POST /ordering/qr` | Public QR token validation; returns the room or counter context. |
| `POST /ordering/corporate-identity` | Rate-limited registered-company email validation for counter QR orders. |
| `POST /ordering/quote` | Public guest or walk-in estimate using QR, tier and item selections. |
| `POST /staff/workspace/quote` | Role-scoped estimate, including corporate contract rates for eligible billing staff. |
| `GET /staff/workspace/orders` and `/orders/:id` | Role- and assignment-scoped order lookup and timeline. |
| `GET /staff`, `PUT /staff/:id/permissions` | Admin directory with active grants and atomic permission-set updates including expected current grants. |
| `GET /hotel/stays/active`, `/hotel/guests`, `/hotel/qr/directory` | Active stay blockers, guest search, and one QR metadata row per room/counter. |
| `GET /staff/workspace/assigned-stays` | Room boy's assigned active stays. |
| `GET /staff/workspace/customers` | Admin/cashier walk-in and corporate lookup. |
| `GET /staff/workspace/invoices` and `/invoices/:id` | Admin/cashier invoices and server-calculated balances. |
| `GET /staff/workspace/dashboard`, `/approvals`, `/qr-codes`, `/audit`, `/notification-delivery` | Admin operational and oversight views. |
| `GET /staff/billing/orders/:id/approval` | Current verified price, tax and high-value approval status for eligible staff. |
| `POST /staff/processing/orders/:id/items/:itemId/issues` | Assigned processor records an issue during processing. Damage/stain requires an uploaded photo. |
| `POST /corporate/invoices/view` | Secure invoice link, optionally with `invoiceNo` from the same company account. |

Lookup lists accept `offset` and `limit` where paginated; order and invoice lists
accept `search` and `status`. Orders also support `category`, `staffId`, `tierId`
and `attention` (overdue, unassigned, approval, all). `COMPLETED` is a read-only
filter for Delivered and Collected orders. Approval exception filtering is Admin-only.
The Admin dashboard includes priority order exceptions, pending folio and failed
notification previews, and current high-value approval review counts. Quotes are estimates and the server recalculates
the charge during the normal billing transaction. Public corporate ordering
does not disclose private contract rates based solely on a typed email address.

QR issuance returns the raw token once. The web QR management screen generates a
locally rendered code for the current deployment's `/order#qr=...` entry route.
Existing code tokens are not retrievable; rotate to print a replacement. Customer
order submission screens are implemented in the customer-ordering milestone.
