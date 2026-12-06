# DPC browser smoke tests

## Authenticated multi-user load test

With the local client and API already running, run:

```powershell
npm run test:load:playwright
```

This standalone Playwright runner uses real Chromium contexts for 5, 15, and 25
simultaneous staff journeys (directory/search, calendar, Bible study groups).
It also uses Playwright request contexts for 10, 25, 50, and 100 concurrent API
users across 19 GET endpoints, with 250 ms think time per user and 15-second
stages. Each API user has at most one in-flight request. These are short burst
checks, not a sustained capacity or soak test.

The runner creates distinct temporary Admin accounts, signs short-lived sessions
with the local configured JWT secret, exercises normal server authentication,
and removes its accounts in `finally`. It excludes the password/login workload.
It blocks browser writes and does not mock API responses. Existing church records
are browsed but not edited. Only localhost URLs and database connections work.

The shared-IP scenario intentionally tests the configured 300/minute/IP limit.
Separate browser/API scenarios send distinct synthetic `X-Forwarded-For` values
through the API's existing `trust proxy = 1` behavior to model clients behind a
trusted proxy. This is simulated networking, not 100 physical LAN devices.
No limiter settings are changed. Deployment proxy configuration affects whether
real users receive separate limits or share one.

Results and browser screenshots are written to `test-results/load-test/`.
API p95 measures complete responses including body download; browser network
timings measure response-header arrival. Browser pass criteria require all
journeys to finish within a 30-second p95, without runtime/API/transport errors.
API pass criteria require zero errors and successful-response p95 <= 1 second.
Treat 429 responses as rejected work, never successful throughput.

Optional environment variables: `LOAD_BROWSER_USERS` (comma-separated levels),
`LOAD_API_USERS`, `LOAD_DURATION_SECONDS`, and `LOAD_SKIP_API=1` for a browser-only
rerun. Client and API URL overrides match the smoke test configuration below.
The current runner tests reads, not concurrent writes or event check-in races.

Playwright runs Chromium against the real DPC client and API. It checks backend
health, the startup/login page, password visibility, required username validation,
invalid credentials, expired sessions, and mobile login layout. With credentials,
it also checks login, live dashboard data, session persistence, member search,
calendar navigation, and logout.

## Run

```powershell
npm install
npx playwright install chromium
# Start the backend in another terminal if it is not already running:
npm run dev:server
# Then run the tests (Vite starts automatically if needed):
npm run test:e2e
```

Use an existing Admin, Pastor, or Coordinator test account for the authenticated
test. Set `DPC_TEST_USERNAME` and `DPC_TEST_PASSWORD` as environment variables, or
put them in the git-ignored `.env.playwright.local` file at the project root.
Without both values, the authenticated test is explicitly skipped.

Optional environment variables:

- `PLAYWRIGHT_BASE_URL`: existing client URL (default `http://127.0.0.1:3000`).
- `PLAYWRIGHT_API_URL`: backend origin without `/api` (default `http://127.0.0.1:4000`).

```powershell
npm run test:e2e:headed  # Watch Chromium execute the tests
npm run test:e2e:ui      # Interactive test runner
npm run test:e2e:report  # Open the latest HTML report
```

Tests do not add, edit, or delete church records. Browser API writes other than
login are blocked and fail the suite. Normal login may update the server's existing
login bookkeeping. Each test gets a fresh browser profile. The backend is not
automatically started because its startup runs migrations and email jobs.

Screenshots are saved in `test-results/` and the HTML report in
`playwright-report/`. Both are git-ignored and may contain private church data.
Authenticated tests disable traces/video so login credentials are not recorded
there. Public test failures retain a diagnostic trace.

Run with one worker to respect the local API's rate limits. Avoid repeatedly
running login tests in a short period: the API allows ten authentication requests
per fifteen minutes.

These are initial browser smoke checks, not coverage of every DPC feature or the
Electron desktop shell. Firefox and WebKit are not installed by this setup.
