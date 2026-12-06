# Local volume test data

Run `npm run seed:load -- --dry-run` from the repository root to validate the
fixture in a transaction that is rolled back. Run `npm run seed:load` to save it.
The script loads the root `.env`, then fills missing variables from `server/.env`,
matching the database configuration precedence used by the app. Only localhost
database targets are accepted. Initialize the app schema first.

The default fixture adds **1,000 rows to each of 37 tables (37,000 rows)** across
accounts, households, members, family trees, events, registrations, attendance,
announcements, Bible study, duty and dishwashing teams/schedules, funds,
donations, services, planned visits, invitations, notifications, audit logs, and
Bible reading progress. Existing rows remain. Labels use `LOADTEST-1K`;
synthetic email addresses use `example.invalid`. A second run refuses to add
duplicates. `LOAD_SEED_COUNT` can override the default (2–10,000).

Roles, core ministries, settings, notification rules, delivery queues, mobile
credentials and synchronization infrastructure are excluded. Test accounts have
a discarded random password, invitation links are disabled, and recurring event
templates are inactive. No email or push delivery is queued. Notifications belong
to the synthetic accounts. Historical Sunday services span about 20 years to
allow 1,000 unique weekly dates; this fixture changes aggregate reports.

`server/load-seed-report.json` records before/after counts and exact inserted
keys for later cleanup. Keep this local inventory with the test database. This
fixture verifies data volume and relational constraints; it does not establish
HTTP performance or concurrent-user capacity.
