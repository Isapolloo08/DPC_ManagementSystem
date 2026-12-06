import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { db, initSchema, pool, sql } from './schema';

test('schema initialization rejects unreachable database instead of reporting success', async t => {
  const failure = Object.assign(new Error('connect ENETUNREACH'), { code: 'ENETUNREACH' });
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  t.mock.method(sql, 'unsafe', async () => { throw failure; });
  await assert.rejects(initSchema(), error => error === failure);
});

test('strict empty setup fails on an otherwise ignored initialization error',async t=>{
  const failure=new Error('Column migration failed');
  t.mock.method(console,'log',()=>{});
  let calls=0;
  t.mock.method(sql,'unsafe',async()=>{if(++calls===2)throw failure;return [];});
  t.mock.method(db,'run',async()=>({lastInsertRowid:null,changes:1}));
  t.mock.method(db,'get',async()=>({value:'empty'} as any));
  await assert.rejects(initSchema({emptyInstallation:true,strict:true}),error=>error===failure);
});

after(async () => { await pool.end(); });
