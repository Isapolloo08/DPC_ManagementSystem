import {mkdtemp,open,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {db} from '../db/schema';

type Reader={query:(query:string,params?:any[])=>Promise<{rows:any[]}>};
type Transaction=<T>(work:(reader:Reader)=>Promise<T>)=>Promise<T>;
const fullQueries: [string,string][] = [
  ["roles", "SELECT * FROM roles ORDER BY id ASC"],
  ["ministries", "SELECT * FROM ministries ORDER BY id ASC"],
  ["system_lookups", "SELECT * FROM system_lookups ORDER BY id ASC"],
  ["system_settings", "SELECT * FROM system_settings ORDER BY key ASC"],
  ["users", "SELECT id, name, username, email, password_hash, role_id, created_at FROM users ORDER BY id ASC"],
  ["user_ministries", "SELECT * FROM user_ministries ORDER BY id ASC"],
  ["households", "SELECT * FROM households ORDER BY id ASC"],
  ["members", "SELECT * FROM members ORDER BY id ASC"],
  ["events", "SELECT * FROM events ORDER BY id ASC"],
  ["event_registrations", "SELECT * FROM event_registrations ORDER BY id ASC"],
  ["attendance", "SELECT * FROM attendance ORDER BY id ASC"],
  ["announcements", "SELECT * FROM announcements ORDER BY id ASC"],
  ["bible_study_topics", "SELECT * FROM bible_study_topics ORDER BY id ASC"],
  ["bible_study_groups", "SELECT * FROM bible_study_groups ORDER BY id ASC"],
  ["bible_study_members", "SELECT * FROM bible_study_members ORDER BY id ASC"],
  ["duty_teams", "SELECT * FROM duty_teams ORDER BY id ASC"],
  ["duty_team_members", "SELECT * FROM duty_team_members ORDER BY id ASC"],
  ["duty_schedules", "SELECT * FROM duty_schedules ORDER BY id ASC"],
  ["dishwashing_roster", "SELECT * FROM dishwashing_roster ORDER BY id ASC"],
  ["audit_logs", "SELECT * FROM audit_logs ORDER BY id ASC LIMIT 5000"],
  ["family_people", "SELECT * FROM family_people ORDER BY id"],
  ["family_relationships", "SELECT * FROM family_relationships ORDER BY id"],
  ["event_invitation_links", "SELECT * FROM event_invitation_links ORDER BY id"],
  ["event_invitation_responses", "SELECT * FROM event_invitation_responses ORDER BY id"],
  ["event_guest_attendance", "SELECT * FROM event_guest_attendance ORDER BY response_id"],
  ["event_attendance_ministry_sessions", "SELECT * FROM event_attendance_ministry_sessions ORDER BY event_id,ministry_id"],
  ["event_attendance_sessions", "SELECT * FROM event_attendance_sessions ORDER BY event_id"],
  ["invitation_sync_node", "SELECT id,identity,source_enabled,source_id,source_url FROM invitation_sync_node"],
  ["invitation_sync_receipts", "SELECT * FROM invitation_sync_receipts ORDER BY submission,revision"],
  ["planned_visits", "SELECT * FROM planned_visits ORDER BY id"],
  ["visit_sync_receipts", "SELECT * FROM visit_sync_receipts ORDER BY submission,revision"],
  ["recurring_sunday_events", "SELECT * FROM recurring_sunday_events ORDER BY id"],
  ["recurring_event_ministries", "SELECT * FROM recurring_event_ministries ORDER BY recurring_event_id, ministry_id"],
  ["event_ministries", "SELECT * FROM event_ministries ORDER BY event_id, ministry_id"]
];
const yearQueries: [string,string][] = [
  ["events", "SELECT * FROM events WHERE EXTRACT(YEAR FROM start_time) = $1 ORDER BY id ASC"],
  ["event_registrations", "\n          SELECT er.* FROM event_registrations er\n          JOIN events e ON er.event_id = e.id\n          WHERE EXTRACT(YEAR FROM e.start_time) = $1\n          ORDER BY er.id ASC\n        "],
  ["attendance", "SELECT * FROM attendance WHERE EXTRACT(YEAR FROM checked_in_at) = $1 ORDER BY id ASC"],
  ["duty_schedules", "SELECT * FROM duty_schedules WHERE EXTRACT(YEAR FROM duty_date) = $1 ORDER BY id ASC"],
  ["dishwashing_roster", "SELECT * FROM dishwashing_roster WHERE EXTRACT(YEAR FROM duty_date) = $1 ORDER BY id ASC"],
  ["announcements", "SELECT * FROM announcements WHERE EXTRACT(YEAR FROM created_at) = $1 ORDER BY id ASC"],
  ["members", "SELECT * FROM members WHERE EXTRACT(YEAR FROM created_at) = $1 ORDER BY id ASC"],
  ["event_invitation_links", "SELECT i.* FROM event_invitation_links i JOIN events e ON e.id=i.event_id WHERE EXTRACT(YEAR FROM e.start_time)=$1 ORDER BY i.id"],
  ["event_attendance_ministry_sessions", "SELECT a.* FROM event_attendance_ministry_sessions a JOIN events e ON e.id=a.event_id WHERE EXTRACT(YEAR FROM e.start_time)=$1"],
  ["event_attendance_sessions", "SELECT a.* FROM event_attendance_sessions a JOIN events e ON e.id=a.event_id WHERE EXTRACT(YEAR FROM e.start_time)=$1"],
  ["event_guest_attendance", "SELECT a.* FROM event_guest_attendance a JOIN event_invitation_responses r ON r.id=a.response_id JOIN events e ON e.id=r.event_id WHERE EXTRACT(YEAR FROM e.start_time)=$1"],
  ["event_invitation_responses", "SELECT r.* FROM event_invitation_responses r JOIN event_invitation_links i ON i.id=r.invitation_id JOIN events e ON e.id=i.event_id WHERE EXTRACT(YEAR FROM e.start_time)=$1 ORDER BY r.id"],
  ["recurring_sunday_events", "SELECT * FROM recurring_sunday_events ORDER BY id"],
  ["recurring_event_ministries", "SELECT * FROM recurring_event_ministries ORDER BY recurring_event_id, ministry_id"],
  ["event_ministries", "SELECT em.* FROM event_ministries em JOIN events e ON e.id=em.event_id WHERE EXTRACT(YEAR FROM e.start_time)=$1"]
];

/** A consistent snapshot, written in bounded batches before HTTP headers are sent. */
export async function prepareBackupFile(year:number|null,exportedBy:string,signal:AbortSignal,transaction:Transaction=db.transaction) {
  const directory=await mkdtemp(join(tmpdir(),'dpc-backup-'));
  const filePath=join(directory,'backup.json');
  const dispose=async()=>{
    await unlink(filePath).catch(error=>{if(error.code!=='ENOENT')throw error;});
    await rmdir(directory).catch(error=>{if(error.code!=='ENOENT')throw error;});
  };
  try {
    const file=await open(filePath,'wx',0o600);
    const counts:Record<string,number>={};let totalRows=0;let bytes=0;const hash=createHash('sha256');
    try {
      await transaction(async reader=>{
        await reader.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        await reader.query("SET LOCAL statement_timeout = '60s'");
        const write=async(text:string)=>{signal.throwIfAborted();await file.writeFile(text,'utf8');hash.update(text,'utf8');bytes+=Buffer.byteLength(text,'utf8');};
        const metadata={system:'DPC-ManagementSystem',version:'1.0',backupType:year?`Year_${year}`:'Full_Database',targetYear:year||'ALL',createdAt:new Date().toISOString(),exportedBy};
        await write(JSON.stringify(metadata).slice(0,-1)+',"data":{');
        const queries=year?yearQueries:fullQueries;
        for(let index=0;index<queries.length;index++) {
          signal.throwIfAborted();
          const [name,query]=queries[index];counts[name]=0;
          await reader.query(`DECLARE backup_cursor NO SCROLL CURSOR FOR ${query}`,query.includes('$1')?[year]:[]);
          await write((index?',':'')+JSON.stringify(name)+':[');
          let first=true;
          try {
            while(true) {
              signal.throwIfAborted();
              const {rows}=await reader.query('FETCH FORWARD 250 FROM backup_cursor');
              if(!rows.length)break;
              for(const row of rows){await write((first?'':',')+JSON.stringify(row));first=false;counts[name]++;totalRows++;}
            }
          } finally {await reader.query('CLOSE backup_cursor');}
          await write(']');
        }
        await write('},"totalRows":'+totalRows+',"tableCounts":'+JSON.stringify(counts)+'}');
      });
    } finally {await file.close();}
    return {filePath,totalRows,counts,bytes,sha256:hash.digest('hex'),dispose};
  } catch(error) {await dispose();throw error;}
}
