// Called by the isolated PowerShell integration fixture, never against the app DB.
const assert = require('node:assert/strict');
const path = require('node:path');
const {runImport,runEmptySetup,connectionUrl} = require('./databaseSetup');
const {Client} = require('pg');
const {spawnSync} = require('node:child_process');
(async()=>{
  const args={scriptPath:path.join(__dirname,'..','scripts','Import-Database.ps1'),backupFile:process.argv[2],connection:{host:'127.0.0.1',port:Number(process.argv[3]),database:'import_native_bridge',username:'postgres',password:'fixture@pass$word'}};
  await runImport(args);
  await assert.rejects(runImport(args),/already exists/);
  console.log('PASS: native desktop bridge imports a real backup and reports existing database errors.');
  const freshConnection={...args.connection,database:'empty_native_setup'};
  const bootstrapPath=path.join(__dirname,'..','server','dist','db','setup-empty.js');
  try { await runEmptySetup({bootstrapPath,connection:freshConnection}); }
  catch(error) {
    // Diagnose only inside this temporary fixture database.
    const diagnostic=spawnSync(process.execPath,['-e',`const {initSchema,pool}=require('./server/dist/db/schema');initSchema({emptyInstallation:true,strict:true}).catch(e=>console.error(e.message)).finally(()=>pool.end());`],{cwd:path.join(__dirname,'..'),env:{...process.env,DATABASE_URL:connectionUrl(freshConnection)},encoding:'utf8'});
    console.error(diagnostic.stdout,diagnostic.stderr);
    throw error;
  }
  const client=new Client({connectionString:connectionUrl(freshConnection)});
  try {
    await client.connect();
    const references=['roles','ministries','system_lookups','system_settings','notification_rules','invitation_sync_node','visit_sync_state'];
    const tables=await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public'");
    assert.ok(tables.rowCount>40,'Fresh setup must create the complete system schema.');
    for(const {tablename} of tables.rows) {
      if(references.includes(tablename))continue;
      const count=await client.query(`SELECT count(*) FROM "${tablename}"`);
      assert.equal(Number(count.rows[0].count),0,`${tablename} should start empty`);
    }
    assert.equal(Number((await client.query('SELECT count(*) FROM roles')).rows[0].count),6);
    const restart=spawnSync(process.execPath,['-e',`const {initSchema,pool}=require('./server/dist/db/schema');initSchema().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>pool.end());`],{cwd:path.join(__dirname,'..'),env:{...process.env,DATABASE_URL:connectionUrl(freshConnection)},encoding:'utf8'});
    assert.equal(restart.status,0,restart.stderr);
    for(const table of ['users','recurring_sunday_events','dishwashing_teams'])assert.equal(Number((await client.query(`SELECT count(*) FROM ${table}`)).rows[0].count),0,`${table} must remain empty after restart`);
    await assert.rejects(runEmptySetup({bootstrapPath,connection:freshConnection}),/already exists/);
    console.log('PASS: complete system schema created without business records or accounts; stays empty on normal startup; existing database protected.');
  } finally {await client.end();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
