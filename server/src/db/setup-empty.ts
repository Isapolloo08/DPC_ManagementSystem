import {Client} from 'pg';

/** Run in a dedicated desktop child process; never start the HTTP server or background jobs. */
export async function createEmptyDatabase() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('Database connection is required.');
  const target = new URL(raw);
  const database = decodeURIComponent(target.pathname.slice(1));
  if (!['postgres:', 'postgresql:'].includes(target.protocol) || !['localhost','127.0.0.1','[::1]'].includes(target.hostname) || !/^[a-z][a-z0-9_]{0,62}$/.test(database) || ['postgres','template0','template1'].includes(database)) {
    throw new Error('A new local database name is required.');
  }
  const maintenance = new URL(target);
  maintenance.pathname = '/postgres';
  const admin = new Client({connectionString:maintenance.toString(), connectionTimeoutMillis:10000});
  try {
    await admin.connect();
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[database]);
    if (exists.rowCount) throw new Error('Database already exists. Choose a new name.');
    // The identifier is constrained above; CREATE DATABASE cannot run in a transaction.
    await admin.query(`CREATE DATABASE "${database}" TEMPLATE template0`);
  } finally { await admin.end(); }
  console.log('DPC_SETUP_STAGE:initializing');

  // Import after selecting the target. schema.ts respects the explicit child DATABASE_URL.
  const {initSchema, db, pool} = await import('./schema');
  try {
    await initSchema({emptyInstallation:true,strict:true});
    const businessTables = ['users','members','households','events','attendance','announcements',
      'bible_study_groups','bible_study_topics','bible_study_sessions','bible_study_attendance',
      'duty_teams','duty_schedules','dishwashing_roster','dishwashing_teams','dishwashing_schedules',
      'recurring_sunday_events','notifications','audit_logs','planned_visits','family_people'];
    for (const table of businessTables) {
      const result = await db.get<{count:string}>(`SELECT count(*) FROM "${table}"`);
      if (Number(result?.count) !== 0) throw new Error('Fresh database unexpectedly contains business records.');
    }
    console.log('DPC_SETUP_STAGE:saving');
  } finally { await pool.end(); }
}

if (require.main === module) {
  createEmptyDatabase().catch(error => {
    // Only a classification crosses IPC; SQL, credentials and stack traces stay out of the UI.
    const code = error?.code === '42P04' || /already exists/i.test(error?.message || '') ? 'EXISTS'
      : error?.code === '28P01' ? 'AUTH'
      : ['ECONNREFUSED','ETIMEDOUT','ENOTFOUND'].includes(error?.code) ? 'CONNECTION'
      : error?.code === '42501' ? 'PERMISSION' : 'SCHEMA';
    console.error(`DPC_SETUP_ERROR:${code}`);
    process.exitCode = 1;
  });
}
