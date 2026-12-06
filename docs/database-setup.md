# Set up a database on a new Master PC

## Desktop modal (Ctrl+D)

Open the Windows desktop app and press **Ctrl+D**. This works at the login screen, even before the app can connect to a database. If the app was running during an update to its Electron code, close and restart it first to load the new native bridge.

On startup, the Master PC checks the active DPC database connection without changing data. Setup opens automatically only when PostgreSQL reports that the configured database is missing. An existing database keeps setup closed, even if it has no users or tables. Authentication failures and unavailable PostgreSQL services show a connection error instead. Client PCs do not check a local database. Ctrl+D remains available for manual setup and troubleshooting.

Use **Check connection** to verify the entered PostgreSQL credentials and whether the requested database name already exists. Creating or importing also repeats this check before setup. Checks do not save credentials, create databases, or change existing data. PostgreSQL installations using trust authentication can accept a connection without validating a password; use PostgreSQL password authentication to require password verification.

### Start fresh without a backup

The modal defaults to **Start fresh**. Enter the local PostgreSQL username/password, port and a new database name, then click **Create empty database**. It creates the database and runs the application's current schema initializer, including the same schema updates used at normal startup. It does not require `psql` or a backup file; PostgreSQL itself must already be installed and running, and the selected PostgreSQL user needs permission to create a database.

The new installation contains required roles, ministries, lookup values, settings, notification rules, and internal synchronization state. Members, households, events, attendance, rosters, recurring Sunday templates, and user accounts stay empty. After restarting, the existing initial setup screen asks you to create your first Admin account. A stored `installation_profile=empty` setting prevents later startups from adding the legacy default Admin account, dishwashing teams, or Sunday templates.

Schema initialization errors stop setup. The active connection is saved only after successful verification; a new database is retained for inspection on failure. Existing databases are always refused rather than cleared or replaced.

### Import an existing backup

1. Make sure the PC is in Master mode (Ctrl+P configures Master/Client mode).
2. Select **Import backup** and choose a trusted `.sql`, `.backup`, or `.dump` file using the native file picker.
3. Enter local PostgreSQL credentials and a **new** database name, then select **Create & import**.
4. Keep the app open while it creates the database, imports the backup, and checks the DPC core tables.
5. Select **Restart app**, then sign in with an account from the backup.

Importing a backup requires PostgreSQL Command Line Tools as well. Client PCs use the Master PC address; they do not create or import a local copy. Web browsers show an explanation and cannot invoke local database tools.

### Apply the new connection

The completion screen shows the selected database. Choose **Restart app** to apply it; editing a field or checking the connection alone does not change the active database. The button waits for the old backend process to exit, starts a replacement with the saved database, and waits for HTTP listening and successful schema initialization. The backend reports its actual database name over private process IPC; only a matching database allows the UI to reload. Failures leave the setup screen visible for retry. The same button works in development.

The import option uses the same PowerShell importer as the standalone helper below. File contents stay outside renderer memory. Both setup options save the connection using Electron `safeStorage` encryption in `database-connection.json` under the Windows application user-data directory. This setting takes precedence over bundled environment defaults and survives application upgrades. In unpackaged development and preview runs, setup also updates the checkout's `.env` and `server/.env`. The desktop startup check and spawned backend resolve the same connection.

`npm run electron:start` now builds the server and lets Electron own its backend child, in both development and packaged builds. When upgrading from the previous development launcher, stop the old Electron development command and any separately started backend on port 4000, then run the updated command once. A separately launched `npm run dev:server` remains independent and must be stopped/restarted by its owner; the desktop app does not kill unrelated processes occupying a port.

## Automatic administrator recovery

At Master server startup, an installation with existing users but no Admin, Pastor, or legacy IT Admin automatically receives an account named **Admin IT**, assigned the current **Admin** role. Existing users, roles, and passwords are preserved. Empty installations still use initial account registration. A repeated or simultaneous startup creates only one recovery account.

The username is `admin.it`, with a random suffix if that login is already taken. A unique random password is saved locally before the account is committed; it is never returned by the public setup-status API. For the desktop app, retrieve the newest `admin-recovery-*.json` from `%APPDATA%\DPC Management System\recovery` on the Master PC. For a standalone or development backend, use the `.recovery` folder in the server working directory, or configure `DPC_RECOVERY_DIRECTORY`. The server logs the exact file path, without the password. The file identifies its database. Sign in, change the password in Profile, then delete the recovery file. Protect access to this local folder.

If startup recovery fails, no account is committed. The login page retains a recovery notice with instructions to restart the Master PC app and inspect startup errors. Restart the backend development session after installing this update.

## Standalone helper

Install PostgreSQL (including Command Line Tools) and copy this checkout and a trusted backup to the Master PC. Close DPC before importing. This helper runs on Windows PowerShell 5.1 or newer and needs no Node.js dependencies.

1. Double-click `Import-Database.cmd` in the project root.
2. Enter the full backup path, a **new** database name, local PostgreSQL host/port, username and password. Password entry is hidden.
3. Review the target and type `IMPORT`.
4. After verification, choose whether to save the connection to this checkout's root `.env` and `server/.env`. Other settings are preserved. These files contain credentials; keep them private.
5. Restart DPC, select Master PC mode, and sign in using an account from the backup. Client PCs only need the Master PC address.

Existing databases are refused, including an empty database with the same name. No existing database is dropped. Failed imports retain the newly created database for inspection; correct the error and retry with another new name. Configuration changes happen only after a successful restore and core-table check. The check is not a full application compatibility test; use a backup from the same app version and verify login and records after starting DPC.

## Backup formats

- `.backup` / `.dump`: PostgreSQL custom or tar archive created by `pg_dump`. Restored with `pg_restore`, without the source owners and grants.
- `.sql`: a plain, single-database `pg_dump`, **without** `--create`, `--clean`, or explicit transaction control. Avoid `pg_dumpall` and scripts that switch databases. Source roles referenced by plain SQL must already exist; exporting without ownership and grants avoids that requirement.
- `.json`: use the app's Settings > Backup > Restore feature instead.

Recommended export from the old Master PC (the password is prompted):

```powershell
pg_dump -h localhost -p 5432 -U postgres -d chms_db --format=custom --no-owner --no-acl -f D:\Backups\dpc.backup
```

Use PostgreSQL tools compatible with the backup version; an older `pg_restore` may reject newer archives. The helper finds tools on PATH, then under Program Files\PostgreSQL. You can specify a version explicitly:

```powershell
.\scripts\Import-Database.ps1 -PostgresBin 'C:\Program Files\PostgreSQL\18\bin'
```

Prefer the Ctrl+D modal for a packaged installation. When using the standalone helper instead, pass the actual `server/.env` path under the app's resources directory using `-EnvFile`; the interactive save default targets the source checkout only. An explicit process `DATABASE_URL` takes precedence over dotenv configuration when no modal configuration is saved. A saved modal connection takes precedence over both. App upgrades may replace packaged resource files.

Only restore backups you trust: PostgreSQL dumps contain executable SQL. The importer uses `psql --single-transaction` with `ON_ERROR_STOP`, or `pg_restore --single-transaction --exit-on-error`. See the official [psql documentation](https://www.postgresql.org/docs/current/app-psql.html) and [pg_restore documentation](https://www.postgresql.org/docs/current/app-pgrestore.html).

## Verification

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-database-import.ps1
node --test electron/databaseSetup.test.js
npx playwright test tests/e2e/database-import.spec.ts --project=chromium
```

The integration check starts its own temporary PostgreSQL cluster on a free loopback port, restores generated fixtures through both the helper and the desktop runner, tests refusal and rollback, then stops and removes that cluster. It does not use the application's configured database. Browser tests use a mocked native bridge and API; they do not import into a real database.

## Suggested next setup improvements

1. A first-launch wizard that ties together Master/Client selection, database import, and login verification.
2. Generate application secrets on first setup and preserve the SMTP encryption key when migrating encrypted mail settings.
3. A setup readiness screen for the database, port, LAN connection, and backup folder, with specific fixes for failures.
4. Scheduled backups with a visible last-success status and a periodic restore check.
