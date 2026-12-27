# Room Boy staff app — Phase 1

Expo SDK 58 / React Native. Android is the target platform. Customers continue using the web QR and secure tracking pages. Only `ROOM_BOY` can enter this app; Admin, cashier and Laundry Staff use the staff website.

## Implemented

- Figma S01M sign-in, S01M2 expired session, and S03M profile/sign-out with Inter and the exact Figma logo.
- Expo Router routes in `src/app`; protected Room Boy navigation and a clear unavailable-role screen. Requests has a foundation landing screen. New request and Delivery are disabled until their approved phases; no fabricated counts/orders are displayed.
- The Figma header ellipsis opens Account in Phase 1. The notification menu and inbox are deferred to Phase 5. The four bottom navigation slots stay in their supplied positions.
- `POST /auth/token` followed by `GET /staff/me`; 15-minute sessions follow the backend's expiry response. No refresh-token or remote-logout behavior is invented.
- SecureStore persists only token/expiry. Passwords, staff profiles and customer data are not saved. Expiry and sign-out clear the token; a storage failure blocks access until cleanup succeeds.
- Cold restore and foreground profile checks; offline retry; deactivation/role-change handling; stale-response cancellation; duplicate-tap protection and login cooldown. Individual operation 403s remain permission errors; 401s end the session.
- API timeout/error handling, development URL configuration, keyboard-aware scrolling, safe-area handling, accessibility labels and scalable text.

## Run in the IDE

Use Node.js 24 and the root's pinned pnpm version. From the repository root:

```powershell
pnpm install --frozen-lockfile
Copy-Item apps/mobile/.env.example apps/mobile/.env
```

Edit `apps/mobile/.env` to set `EXPO_PUBLIC_API_URL`. The supplied `http://10.0.2.2:3000` reaches the host from a standard Android emulator. For a physical device use the computer's LAN address and connect both devices to the same trusted network. Ensure the API is reachable and Windows Firewall permits the development connection. Restart Expo after changing public environment variables.

Start the existing backend in a separate IDE terminal (with its normal local database and private configuration):

```powershell
pnpm --filter api run start:dev
```

Start Android from another terminal:

```powershell
pnpm --filter mobile run android
```

Use an existing Admin-provisioned Room Boy account. Never commit `.env`, staff credentials or tokens. HTTPS is mandatory in a production JS build; the app permits HTTP configuration only in development. Vite's `/api` proxy is not used by native clients.

There is no custom native project checked in. Use the installed SDK-compatible Expo Go for the foundation when supported, or create a development build through Expo tooling/config plugins. Do not hand-edit generated Android/iOS directories. SecureStore authentication must be exercised on an Android runtime, not a browser.

## Automated verification

```powershell
pnpm --filter mobile run lint
pnpm --filter mobile run typecheck
pnpm --filter mobile run test
```

The Node tests exercise the same session controller/API client used by the app, with injected storage, time and transport: all roles, invalid credentials, cooldown, restore/offline retry, secure-storage read/write/delete failures, stale responses, concurrent sign-out, deactivation, operation permissions and expiry during a request. These do not prove native SecureStore or navigation rendering.

Opt-in real API contract verification requires a **fresh, dedicated, empty** PostgreSQL database named `fareway_test_<unique suffix>`. Set `TEST_DATABASE_URL` privately in the terminal, then:

```powershell
# In an API terminal, set DATABASE_URL to the SAME isolated test database first.
pnpm --filter api exec prisma migrate deploy --config prisma7.config.ts
pnpm --filter api run build
pnpm --filter mobile run test:api
```

`test:api` refuses non-test database names and a database with existing staff. It starts the actual NestJS app on an ephemeral loopback port, creates synthetic staff, verifies login/profile/restore and every role's mobile gate, checks 403/401, deactivation, failed credentials and login throttling, and verifies persisted Admin audit. Messaging is disabled in this process; it creates no orders, invoices or price rules. The synthetic database is retained for inspection. Do not reuse it for another run; use a fresh test database.

To verify Android JS bundling from `apps/mobile`:

```powershell
pnpm exec expo export --platform android --output-dir ../../.local/mobile-review/android
```

This bundles JavaScript/assets; it does not install an APK or replace Android runtime testing.

## Android acceptance still required

- Compare S01M/S01M2/S03M against their live Figma references at 390px and a small Android screen; check the exact logo slot, Inter weights, safe areas, keyboard/IME, scroll and large text.
- Login as a test Room Boy, open Account and sign out; verify back/deep links cannot reopen private screens.
- Restart to verify SecureStore restore; test background expiry, offline restore/retry and account deactivation while backgrounded.
- Deny secure-storage access/fail persistence through the test harness; ensure no signed-in screen appears. Confirm app restart after sign-out has no stored token.
- Test rapid submit/back taps and all other roles. Keep passwords/tokens out of screenshots and logs.

The development machine had Android SDK tools but no AVD or connected device during Phase 1 work. Android screen, native storage and device interaction verification must be reported separately from code/API checks.

## Verification record — 26 December 2026

Passed: mobile lint and TypeScript; 27 session/API-client tests; Expo dependency compatibility; Expo Doctor 20/20; Android Hermes JavaScript/assets export; web lint/build; 127 existing API unit tests; API build; and the real NestJS authentication contract test against freshly migrated PostgreSQL `fareway_test_mobilemy4hnvv8` with synthetic staff and real messaging disabled. The isolated database is retained for inspection. No price, order or invoice records were required.

Expo's compatibility tool aligned the existing SDK 58 project to Expo `~58.1.5`, status bar `~58.0.6` and React Native `0.88.2`. React remains `19.3.0`. Inter imports are limited to the three used font files. ESLint 9 is used because the supplied Expo React lint plugin fails under ESLint 10.

Android runtime/Figma comparison, on-device SecureStore, keyboard, back/deep-link behavior and accessibility interaction remain unverified. A successful JS bundle or injected-storage test is not a substitute for those checks. No hosted CI has run for this uncommitted branch.

## Scope and follow-up

No backend or database changes are required for Phase 1. Minimum account/sign-out was brought into Phase 1 as approved; full operational polish remains Phase 5. This app has no camera, uploads, requests mutation, delivery mutation, push provider, payment or PMS integration yet.

Before Phase 2, complete Android foundation checks and approve Phase 2. Before implementing later frames, retrieve their current design context/screenshots. New-request submission must reconcile uncertain results before retrying; no backend idempotency-key contract currently exists.

## Commit and push when ready

No commit or push is performed automatically. Review the actual diff first. From the repository root on `mobile/room-boy-foundation`:

```powershell
git status --short
git diff --check
git add apps/mobile pnpm-lock.yaml .github/workflows/ci.yml
git diff --cached --stat
git commit -m "feat(mobile): add Room Boy authentication and session foundation"
git push -u origin mobile/room-boy-foundation
```

The branch was created from merged main `27b4301d93e4518ef26fec49162b2a6db67c96a8`. The explicit push target avoids its initial `origin/main` upstream. A draft PR is appropriate after review and passing checks, with Android verification clearly marked pending if still outstanding. A ready-for-review Phase 1 PR should include Android acceptance evidence. Do not merge without explicit instruction.
