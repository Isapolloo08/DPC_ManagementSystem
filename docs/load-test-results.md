# Local multi-user performance test — 10 November 2026

Executed with Playwright against the running local client (port 3000) and API (port 4000), using church_db with the volume fixture. This is a short, read-only burst benchmark, not a production capacity guarantee.

## Findings

- The 100-user API stage completed 2,427 successful requests across 19 GET endpoints with zero errors, aggregate p95 655 ms, and 155.9 successful requests/second.
- All 25 browser journeys eventually completed without API, transport, or uncaught JavaScript errors. However, journey p95 was 52.6 seconds, exceeding the chosen 30-second target.
- With 25 active users sharing one simulated IP, only 300 of 1,202 requests succeeded; 902 were rejected with HTTP 429. The current 300/minute/IP limiter is a practical constraint when users share an observed source IP.
- The results do not establish that 100 full browser users, concurrent writes, or a sustained workload can be handled acceptably.

## API read workload

Each user sends one request at a time, rotating through all 19 endpoints, with 250 ms think time. Each stage lasts 15 seconds, plus in-flight completion. Latency includes response body download. Successful-response percentiles exclude rejected/failed work, which is counted separately.

| Concurrent users | Requests | Errors | Successful p95 | Successful requests/sec |
| --- | --- | --- | --- | --- |
| 10 | 540 | 0 | 74 ms | 35.8 |
| 25 | 1277 | 0 | 123 ms | 83.7 |
| 50 | 2126 | 0 | 271 ms | 138.3 |
| 100 | 2427 | 0 | 655 ms | 155.9 |

## Full Chromium browser journeys

Each user has a separate authenticated browser context and temporary Admin account. Users start together, open Members & Families, search LOADTEST-1K, browse the calendar and change month, then open Bible Study Groups and verify test data appears. No API response is mocked.

| Simultaneous users | Journeys completed | Journey p95 | API responses | API errors | 30-second target |
| --- | --- | --- | --- | --- | --- |
| 5 | 5/5 | 8.9 s | 325 | 0 | Pass |
| 15 | 15/15 | 25.0 s | 915 | 0 | Pass |
| 25 | 25/25 | 52.6 s | 1481 | 0 | Fail |

An initial run used Playwright's implicit 5-second assertion timeout and stopped the 15/25-user journeys early. Those raw results are retained in api-and-initial-browsers.json. Browser stages were rerun with explicit 30-second assertion waits; the table above uses that completed rerun. No application performance change was made between runs.

## Per-endpoint results at 100 API users

| Endpoint | Requests | Successful p95 | Errors |
| --- | --- | --- | --- |
| `/api/services` | 127 | 816 ms | 0 |
| `/api/study-topics?page=1&limit=20` | 128 | 807 ms | 0 |
| `/api/members?page=1&limit=20` | 128 | 668 ms | 0 |
| `/api/members?page=1&limit=20&search=LOADTEST-1K` | 127 | 667 ms | 0 |
| `/api/audit?page=1&limit=20` | 125 | 621 ms | 0 |
| `/api/households?page=1&limit=20` | 126 | 617 ms | 0 |
| `/api/auth/me` | 123 | 581 ms | 0 |
| `/api/duty/teams` | 130 | 515 ms | 0 |
| `/api/notifications` | 125 | 496 ms | 0 |
| `/api/duty/schedule` | 130 | 493 ms | 0 |
| `/api/dishwashing/schedule` | 126 | 487 ms | 0 |
| `/api/planned-visits?page=1&limit=20` | 129 | 487 ms | 0 |
| `/api/groups?page=1&limit=20` | 134 | 469 ms | 0 |
| `/api/dishwashing/teams` | 125 | 468 ms | 0 |
| `/api/reports/dashboard` | 127 | 376 ms | 0 |
| `/api/communications/announcements?page=1&limit=20` | 131 | 313 ms | 0 |
| `/api/events?page=1&limit=20` | 129 | 306 ms | 0 |
| `/api/attendance/roster` | 131 | 304 ms | 0 |
| `/api/attendance/today` | 126 | 181 ms | 0 |

## Environment and limits of the result

- Node v24.13.0, 12 logical CPUs, 23.3 GiB RAM. Chromium, Vite development client, API, and PostgreSQL ran on the same machine. This does not isolate browser CPU/resource pressure from server work.
- Dataset observed: 1081 members, 1009 events, 1311 attendance rows, 1010 Bible study groups.
- Distinct-client scenarios use synthetic X-Forwarded-For IPs through the existing trust-proxy setting. The shared-IP scenario uses one synthetic IP. Rate limits were never disabled or raised. A real LAN/reverse-proxy deployment must be measured with its actual source-IP handling.
- Sessions are locally signed, short-lived tokens for distinct temporary accounts. Normal database-backed authentication runs on every protected request. Login/password verification and its separate 10-attempt/15-minute limiter are excluded.
- Browser network measurements in raw JSON describe response-header arrival; the API workload measures complete responses. Neither is a production service-level objective.
- The browser criterion is zero errors and journey p95 <= 30 seconds. API criterion is zero errors and aggregate successful p95 <= 1,000 ms.
- Temporary test accounts removed after both runs: true. Existing records were not edited by the load workload.
- Before the run, a seed serialization mistake was repaired: the 1,000 synthetic households' empty JSON lists had been saved as objects. The seeder now serializes JSON arrays correctly, and all 19 API preflight checks passed afterward.

## Artifacts and rerun

- Run `npm run test:load:playwright` with the local client and API running.
- Runner: scripts/playwright-load-test.cjs. Configuration and methodology: tests/e2e/README.md.
- Raw API and initial browser results: test-results/load-test/api-and-initial-browsers.json.
- Completed browser rerun: test-results/load-test/results.json.
- Screenshots: test-results/load-test/browser-5-users.png, browser-15-users.png, browser-25-users.png. These local artifacts are git-ignored because they can show real church data.

The next performance investigation should reproduce the 25-browser slowdown with a production-built client and separate load-generator machine, then inspect request fan-out, heavy list/report calls, and database pool waits. Shared-IP rate-limit policy also needs a deployment-specific review before claiming multi-user capacity.
