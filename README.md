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

## Run the current foundation

Start each application in a separate terminal from the repository root:

```powershell
pnpm --filter api run start:dev
pnpm --filter web run dev
pnpm --filter mobile run start
```

The API health endpoint is `http://localhost:3000/health`.
The web and mobile applications currently display their starter screens.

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
`fareway_test_<unique suffix>` and apply the existing Prisma migration to it.
Set `TEST_DATABASE_URL` to that database's connection string before running
`test:e2e`. The test creates sample staff, catalog and order records, so use a
dedicated empty test database. Its sample prices and tax rate are test data.

For walk-in tracking links, set `WALK_IN_TRACKING_SECRET` to a separate stable
secret of at least 32 characters and `WALK_IN_TRACKING_VIEW_URL` to the HTTPS
customer tracking page. Keep the secret out of Git. The page reads the token
from the URL fragment and submits it to the walk-in tracking API.
