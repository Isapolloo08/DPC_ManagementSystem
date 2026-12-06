// Local-only volume fixture. Run from the repo root or server directory.
// --dry-run validates every insert and rolls the transaction back.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Client } = require('pg');
const bcrypt = require('bcryptjs');
const root = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(root, '.env'), quiet: true });
require('dotenv').config({ path: path.join(root, 'server/.env'), quiet: true });
const count = Number(process.env.LOAD_SEED_COUNT || 1000);
const dryRun = process.argv.includes('--dry-run');
const tag = 'LOADTEST-1K';
const reportPath = path.join(root, 'server/load-seed-report.json');
const quote = value => '"' + value.replaceAll('"', '""') + '"';

async function main() {
  if (!Number.isInteger(count) || count < 2 || count > 10000) throw new Error('LOAD_SEED_COUNT must be 2–10000.');
  const url = new URL(process.env.DATABASE_URL);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('This fixture only supports a local database.');
  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 5000 });
  await client.connect();
  const report = { tag, count, database: url.pathname.slice(1), dryRun, createdAt: new Date().toISOString(), tables: {} };
  const ids = {};
  const rows = fn => Array.from({ length: count }, (_, i) => fn(i));
  const label = (kind, i) => `${tag} ${kind} ${String(i + 1).padStart(4, '0')}`;
  const email = i => `loadtest.${i + 1}@example.invalid`;
  const date = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const sunday = offset => {
    const d = new Date(); d.setUTCHours(1, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - d.getUTCDay() + offset * 7);
    return d.toISOString().slice(0, 10);
  };
  async function insert(table, records, key = 'id') {
    const columns = Object.keys(records[0]);
    const before = Number((await client.query(`SELECT count(*) FROM ${quote(table)}`)).rows[0].count);
    const keys = [];
    for (let start = 0; start < records.length; start += 200) {
      const values = [];
      const tuples = records.slice(start, start + 200).map(record => '(' + columns.map(column => {
        const value = record[column];
        values.push(value && typeof value === 'object' && (!Array.isArray(value) || column === 'family_members') ? JSON.stringify(value) : value);
        return '$' + values.length;
      }).join(',') + ')');
      const result = await client.query(`INSERT INTO ${quote(table)} (${columns.map(quote).join(',')}) VALUES ${tuples.join(',')} RETURNING ${quote(key)}`, values);
      keys.push(...result.rows.map(row => row[key]));
    }
    const after = Number((await client.query(`SELECT count(*) FROM ${quote(table)}`)).rows[0].count);
    if (after - before !== count) throw new Error(`Unexpected inserted count for ${table}`);
    ids[table] = keys;
    report.tables[table] = { before, added: after - before, after, key, keys };
    console.log(`${table}: +${after - before} (${after} total)`);
  }
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SELECT pg_advisory_xact_lock(73192011)");
    if ((await client.query('SELECT 1 FROM users WHERE username LIKE $1 LIMIT 1', [tag + '%'])).rowCount) throw new Error('This fixture already exists; refusing to duplicate it.');
    const ministries = (await client.query('SELECT id,min_age,max_age FROM ministries ORDER BY id')).rows;
    const role = (await client.query("SELECT id FROM roles WHERE name='Member'")).rows[0];
    if (!ministries.length || !role) throw new Error('Initialize the app before adding volume fixtures.');
    const ministry = i => ministries[i % ministries.length].id;
    const user = i => ids.users[i];
    const member = i => ids.members[i];
    const group = i => ids.bible_study_groups[i];
    const event = i => ids.events[i];
    // The random password is discarded: synthetic accounts have no known login.
    const password_hash = await bcrypt.hash(crypto.randomBytes(48).toString('hex'), 10);
    await insert('users', rows(i => ({ name: label('User', i), username: `${tag}-${i + 1}`, email: email(i), password_hash, role_id: role.id })));
    await insert('user_ministries', rows(i => ({ user_id: user(i), ministry_id: ministry(i) })));
    await insert('households', rows(i => ({ name: label('Household', i), address: 'Synthetic test address, Daet', family_members: [] })));
    await insert('members', rows(i => {
      const m = ministries[i % ministries.length];
      const age = m.min_age + i % Math.max(1, Math.min(m.max_age, 80) - m.min_age + 1);
      const birthday = new Date(); birthday.setUTCFullYear(birthday.getUTCFullYear() - age);
      return { first_name: label('Member', i), last_name: 'Testdata', birthdate: birthday.toISOString().slice(0, 10), gender: i % 2 ? 'Female' : 'Male', contact_email: email(i), household_id: ids.households[i], ministry_id: ministry(i), user_id: user(i), status: 'active', address: 'Synthetic test address, Daet' };
    }));
    await insert('family_people', rows(i => ({ member_id: member(i), household_id: ids.households[i], name: label('Member', i) + ' Testdata' })));
    await insert('family_relationships', rows(i => ({ from_person_id: ids.family_people[i % Math.floor(count / 2)], to_person_id: ids.family_people[Math.floor(count / 2) + Math.floor(i / 2)], kind: 'guardian', parent_role: null })));
    await insert('events', rows(i => ({ title: label('Event', i), description: 'Synthetic volume test event', ministry_id: ministry(i), start_time: sunday(i % 53 - 26) + 'T01:00:00Z', end_time: sunday(i % 53 - 26) + 'T03:00:00Z', location: 'Test Church Hall', created_by: user(i) })));
    await insert('event_ministries', rows(i => ({ event_id: event(i), ministry_id: ministry(i), enabled: true })), 'event_id');
    await insert('event_registrations', rows(i => ({ event_id: event(i), member_id: member(i), status: 'attended' })));
    await insert('attendance', rows(i => ({ member_id: member(i), ministry_id: ministry(i), event_id: i % 2 ? event(i) : null, checked_in_at: sunday(i % 2 ? i % 53 - 26 : i % 26 - 25) + 'T01:00:00Z', checked_in_by: user(i), notes: tag })));
    await insert('announcements', rows(i => ({ title: label('Announcement', i), body: 'Synthetic volume test announcement.', ministry_id: ministry(i), author_id: user(i) })));
    await insert('bible_study_topics', rows(i => ({ title: label('Study Topic', i), total_chapters: 12, summary_notes: tag })));
    await insert('bible_study_groups', rows(i => ({ name: label('Study Group', i), curriculum: label('Study Topic', i), ministry_id: ministry(i), leader_name: label('User', i), leader_user_id: user(i), meeting_day: 'Wednesday', meeting_time: '18:00', location: 'Test Church Hall', current_chapter: 'Chapter 1', progress_stage: 'discussion' })));
    await insert('bible_study_group_leaders', rows(i => ({ group_id: group(i), user_id: user(i), member_id: member(i), leader_name: label('User', i) })));
    await insert('bible_study_members', rows(i => ({ group_id: group(i), member_id: member(i), member_name: label('Member', i) + ' Testdata' })));
    await insert('bible_study_sessions', rows(i => ({ group_id: group(i), session_date: date(-7), topic_title: label('Study Topic', i), chapter: 'Chapter 1', progress_stage: 'discussion', recorded_by: user(i), notes: tag })));
    await insert('bible_study_attendance', rows(i => ({ group_id: group(i), session_date: date(-7), member_id: member(i), status: i % 5 ? 'present' : 'absent', recorded_by: user(i), notes: tag })));
    await insert('duty_teams', rows(i => ({ name: label('Duty Team', i), ministry_id: ministry(i), leader_id: member(i), leader_name: label('User', i), order_seq: i + 1 })));
    await insert('duty_team_members', rows(i => ({ team_id: ids.duty_teams[i], member_id: member(i) })));
    await insert('duty_schedules', rows(i => ({ team_id: ids.duty_teams[i], duty_date: date((i % 53 - 26) * 7), ministry_id: ministry(i), notes: tag })));
    await insert('dishwashing_teams', rows(i => ({ name: label('Dishwashing Team', i), biblestudy_group_id: group(i), biblestudy_group_ids: JSON.stringify([group(i)]), ministry_id: ministry(i), ministry_ids: JSON.stringify([ministry(i)]), leader_id: member(i), leader_name: label('User', i), order_seq: i + 1 })));
    await insert('dishwashing_team_members', rows(i => ({ team_id: ids.dishwashing_teams[i], member_id: member(i) })));
    await insert('dishwashing_schedules', rows(i => ({ team_id: ids.dishwashing_teams[i], duty_date: sunday(i % 53 - 26), biblestudy_group_id: group(i), ministry_id: ministry(i), assigned_name: label('Dishwashing Team', i), notes: tag })));
    await insert('dishwashing_roster', rows(i => ({ duty_date: sunday(i % 53 - 26), event_name: label('Fellowship', i), biblestudy_group_id: group(i), ministry_id: ministry(i), assigned_name: label('Study Group', i), notes: tag })));
    await insert('funds', rows(i => ({ name: label('Fund', i), description: 'Synthetic test fund', target_amount: 10000 })));
    await insert('donations', rows(i => ({ member_id: member(i), fund_id: ids.funds[i], amount: (i % 20 + 1) * 100, method: 'Cash', notes: tag, donated_at: sunday(i % 26 - 25) + 'T01:00:00Z' })));
    const existingServiceDates = new Set((await client.query("SELECT service_date::text FROM services WHERE service_type='sunday_service'")).rows.map(row => row.service_date));
    const serviceDates = [];
    for (let week = 0; serviceDates.length < count; week++) {
      const candidate = sunday(-week);
      if (!existingServiceDates.has(candidate)) serviceDates.push(candidate);
    }
    await insert('services', rows(i => ({ service_date: serviceDates[i], title: label('Sunday Service', i), status: 'held', notes: tag, created_by: user(i) })));
    await insert('planned_visits', rows(i => ({ receipt_id: crypto.randomUUID(), submission_token: crypto.randomUUID(), payload_hash: crypto.createHash('sha256').update(label('Visit', i)).digest('hex'), visit_date: sunday(i % 12), party: ['Just me', 'With friends', 'With family'][i % 3], bringing_children: false, full_name: label('Visitor', i), email: email(i), questions: 'Synthetic visit for volume testing', staff_notes: tag, status: ['New', 'Contacted', 'Visited', 'Cancelled'][i % 4] })));
    await insert('event_invitation_links', rows(i => ({ event_id: event(i), token: crypto.randomBytes(32).toString('hex'), enabled: false, deadline: date(30) + 'T15:59:59Z', created_by: user(i) })));
    await insert('event_invitation_responses', rows(i => ({ invitation_id: ids.event_invitation_links[i], event_id: event(i), response_key: `${tag}-${i}`, name: label('Guest', i), contact: email(i), answer: ['yes', 'no', 'maybe'][i % 3], reason: i % 3 === 1 ? 'Synthetic decline for testing' : '' })));
    await insert('event_guest_attendance', rows(i => ({ response_id: ids.event_invitation_responses[i], status: ['attended', 'absent', 'excused'][i % 3], reason: tag, recorded_by: user(i) })), 'response_id');
    await insert('recurring_sunday_events', rows(i => ({ title: label('Recurring Event', i), month: i % 12 + 1, week_pattern: 'first_sunday', target_ministry_id: ministry(i), is_active: false, description: tag })));
    await insert('recurring_event_ministries', rows(i => ({ recurring_event_id: ids.recurring_sunday_events[i], ministry_id: ministry(i), enabled: true })), 'recurring_event_id');
    await insert('notifications', rows(i => ({ user_id: user(i), type: 'announcement', title: label('Notification', i), message: 'Synthetic volume test notification', is_read: i % 2 === 0 })));
    await insert('notification_log', rows(i => ({ event_type: 'load_test', event_key: `${tag}-${i}`, channel: 'in_app', recipient: String(user(i)), status: 'skipped', details: { synthetic: true } })));
    await insert('audit_logs', rows(i => ({ user_id: user(i), action: 'LOAD_TEST_SEED', target_table: 'members', target_id: member(i), details: tag })));
    await insert('user_bible_reading_progress', rows(i => ({ user_id: user(i), day_key: '1', notes: tag })));
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
    report.totalAdded = Object.values(report.tables).reduce((sum, t) => sum + t.added, 0);
    if (dryRun) {
      await client.query('ROLLBACK');
    } else {
      // Write the exact inserted keys before commit so a cleanup inventory survives.
      fs.writeFileSync(reportPath, JSON.stringify({ ...report, status: 'pending-commit' }, null, 2));
      await client.query('COMMIT');
      fs.writeFileSync(reportPath, JSON.stringify({ ...report, status: 'committed' }, null, 2));
    }
    console.log(`${dryRun ? 'Validated and rolled back' : 'Committed'} ${report.totalAdded} records across ${Object.keys(report.tables).length} tables.`);
    if (!dryRun) console.log(`Inventory: ${reportPath}`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
