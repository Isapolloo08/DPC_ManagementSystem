import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {prepareBackupFile} from './backupExport';

function fixture(total=601,onFetch?:()=>void,notes='quotes " newline\n unicode \u00f1') {
  let name='',offset=0;const calls:{query:string;params?:any[]}[]=[];
  const reader={query:async(query:string,params?:any[])=>{
    calls.push({query,params});
    if(query.startsWith('DECLARE')){name=query.match(/FROM (\w+)/)![1];offset=0;}
    if(query.startsWith('FETCH')){
      onFetch?.();
      const size=name==='attendance'?Math.min(250,total-offset):0;
      const rows=Array.from({length:size},(_,i)=>({id:offset+i,notes,checked_in_at:'2026-10-13T00:00:00.000Z'}));offset+=size;return {rows};
    }
    return {rows:[]};
  }};
  const transaction=async<T>(work:(r:typeof reader)=>Promise<T>)=>work(reader);
  return {transaction,calls};
}

test('backup snapshot streams multiple batches and preserves JSON metadata and hash',async()=>{
  const fake=fixture();const prepared=await prepareBackupFile(null,'Fixture admin',new AbortController().signal,fake.transaction);
  try {
    const raw=await readFile(prepared.filePath);const parsed=JSON.parse(raw.toString());
    assert.equal(parsed.system,'DPC-ManagementSystem');assert.equal(parsed.version,'1.0');assert.equal(parsed.backupType,'Full_Database');
    assert.equal(parsed.data.attendance.length,601);assert.equal(parsed.data.attendance[600].id,600);
    assert.equal(parsed.totalRows,601);assert.equal(parsed.tableCounts.attendance,601);
    assert.deepEqual(parsed.data.event_attendance_ministry_sessions,[]);
    assert.equal(prepared.bytes,(await stat(prepared.filePath)).size);assert.equal(prepared.sha256,createHash('sha256').update(raw).digest('hex'));
    assert.equal(fake.calls[0].query,'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert(fake.calls.filter(c=>c.query.startsWith('FETCH')).every(c=>c.query==='FETCH FORWARD 250 FROM backup_cursor'));
  } finally {await prepared.dispose();}
  await assert.rejects(access(prepared.filePath));
});
test('year snapshot keeps date filters parameterized and excludes global identity tables',async()=>{
  const fake=fixture(1);const prepared=await prepareBackupFile(2025,'Fixture',new AbortController().signal,fake.transaction);
  try {
    const parsed=JSON.parse(await readFile(prepared.filePath,'utf8'));
    assert.equal(parsed.backupType,'Year_2025');assert.equal(parsed.targetYear,2025);assert.equal(parsed.data.users,undefined);
    const declarations=fake.calls.filter(c=>c.query.startsWith('DECLARE'));
    for(const call of declarations.filter(c=>c.query.includes('$1')))assert.deepEqual(call.params,[2025]);
    assert(declarations.some(c=>c.query.includes('JOIN events')));
  } finally {await prepared.dispose();}
});
test('disconnect abort stops reading without producing a successful backup',async()=>{
  const controller=new AbortController();const fake=fixture(601,()=>controller.abort(new Error('Disconnected fixture')));
  await assert.rejects(prepareBackupFile(null,'Fixture',controller.signal,fake.transaction),/Disconnected fixture/);
  assert.equal(fake.calls.filter(c=>c.query.startsWith('FETCH')).length,1);
});

test('400 MiB snapshot stays bounded under a small JavaScript heap',async()=>{
  const fake=fixture(25600,undefined,'x'.repeat(16384));
  const prepared=await prepareBackupFile(null,'Fixture',new AbortController().signal,fake.transaction);
  try {
    assert(prepared.bytes>=400*1024*1024);assert.equal(prepared.totalRows,25600);
    assert.equal((await stat(prepared.filePath)).size,prepared.bytes);
    console.log(`Snapshot streaming: ${Math.round(prepared.bytes/1048576)} MiB prepared; JS heap ${Math.round(process.memoryUsage().heapUsed/1048576)} MiB`);
  } finally {await prepared.dispose();}
});
