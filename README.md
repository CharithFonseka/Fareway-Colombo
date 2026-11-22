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
