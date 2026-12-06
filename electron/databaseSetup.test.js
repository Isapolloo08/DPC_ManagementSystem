const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {EventEmitter} = require('node:events');
const {validateConnection, connectionUrl, saveConnection, loadConnection, runImport, createSetupController} = require('./databaseSetup');

const input = {host:'localhost',port:5432,database:'new_dpc',username:'postgres',password:'fixture @pass$word\'!',trusted:true};
// Persistence tests use a reversible fixture codec; real encryption belongs to Electron safeStorage.
const encryption = {isEncryptionAvailable:()=>true, encryptString:value=>Buffer.from(value).map(byte=>byte^77), decryptString:value=>Buffer.from(value).map(byte=>byte^77).toString()};

test('connection validation rejects remote targets, system names, invalid ports and untrusted backups', () => {
  for (const override of [{host:'remote.example'},{database:'postgres'},{database:'template1'},{database:'evil;drop database x'},{port:0},{port:2.5},{trusted:false},{password:''}]) {
    assert.throws(()=>validateConnection({...input,...override}));
  }
  const url = new URL(connectionUrl(validateConnection(input)));
  assert.equal(decodeURIComponent(url.password),input.password);
  assert.equal(decodeURIComponent(url.username),input.username);
});

test('saved local configuration survives reload, omits plaintext credentials, and keeps the previous file on encryption failure', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'dpc-config-test-'));
  try {
    assert.equal(loadConnection(directory,encryption),undefined);
    const url = connectionUrl(input);
    saveConnection(directory,encryption,url);
    assert.equal(loadConnection(directory,encryption),url);
    const before = fs.readFileSync(path.join(directory,'database-connection.json'),'utf8');
    assert.ok(!before.includes(input.password) && !before.includes('postgres://'));
    assert.throws(()=>saveConnection(directory,{...encryption,encryptString:()=>{throw Error('fixture');}},'replacement'));
    assert.equal(fs.readFileSync(path.join(directory,'database-connection.json'),'utf8'),before);
    assert.deepEqual(fs.readdirSync(directory),['database-connection.json']);
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
});

test('native runner passes secrets and file paths as data, reports stages and sanitizes SQL errors', async () => {
  for (const code of [0,1]) {
    let invocation;
    const stages = [];
    const promise = runImport({scriptPath:'fixture.ps1',backupFile:'D:\\backup with spaces\\backup.sql',connection:input,onProgress:stage=>stages.push(stage),
      spawnImpl:(executable,args,options)=>{
        invocation={executable,args,options};
        const child = new EventEmitter(); child.stdout=new EventEmitter(); child.stderr=new EventEmitter();
        process.nextTick(()=>{child.stdout.emit('data',Buffer.from('Database created.\n'));child.stderr.emit('data',Buffer.from('sensitive SQL contents'));child.emit('close',code);});
        return child;
      }});
    if (code === 0) await promise;
    else await assert.rejects(promise,error=>!error.message.includes('sensitive SQL contents'));
    assert.equal(invocation.options.windowsHide,true);
    assert.equal(invocation.options.shell,false);
    assert.ok(!invocation.args.join(' ').includes(input.password));
    assert.equal(JSON.parse(invocation.options.env.DPC_DATABASE_IMPORT).password,input.password);
    assert.deepEqual(stages,['restoring']);
  }
});

test('controller refuses Client mode and concurrent import, and persists only after successful restore', async () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'dpc-controller-test-'));
  const backup=path.join(directory,'fixture.backup'); fs.writeFileSync(backup,'fixture');
  let master=false, resolveImport, fail=true, calls=0;
  const controller=createSetupController({directory,encryption,scriptPath:'fixture.ps1',isMaster:()=>master,onProgress:()=>{},chooseFile:async()=>backup,
    run:async()=>{calls++;if(fail)throw Error('fixture failure');await new Promise(resolve=>{resolveImport=resolve;});}});
  try {
    await assert.rejects(controller.import(input),/Master PC/);
    master=true;
    await assert.rejects(controller.import(input),/Choose a backup/);
    assert.deepEqual(await controller.choose(),{cancelled:false,name:'fixture.backup',bytes:7});
    await assert.rejects(controller.import(input),/fixture failure/);
    assert.equal(loadConnection(directory,encryption),undefined);
    assert.equal(controller.busy,false);
    fail=false;
    const pending=controller.import(input);
    assert.equal(controller.busy,true);
    await assert.rejects(controller.import(input),/already running/);
    await assert.rejects(controller.choose(),/already running/);
    resolveImport();
    assert.deepEqual(await pending,{success:true,database:'new_dpc'});
    assert.equal(loadConnection(directory,encryption),connectionUrl(input));
    assert.equal(controller.busy,false);
    assert.equal(controller.imported,true);
    await assert.rejects(controller.import(input),/Restart the app/);
    assert.equal(calls,2);
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
});

test('fresh setup needs no backup, shares the setup lock, and saves only after schema creation succeeds',async()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'dpc-fresh-controller-'));
  let master=false,fail=true,finish;
  const environment=path.join(directory,'.env');fs.writeFileSync(environment,'PORT=4000\nJWT_SECRET=keep-secret\nDATABASE_URL=previous\n');
  const controller=createSetupController({directory,encryption,envFiles:[environment],isMaster:()=>master,onProgress:()=>{},chooseFile:async()=>{throw Error('File picker must not run.');},
    runEmpty:async()=>{if(fail)throw Error('Schema failed');await new Promise(resolve=>{finish=resolve;});}});
  const fresh={...input,trusted:false};
  try {
    await assert.rejects(controller.createEmpty(fresh),/Master PC/);master=true;
    await assert.rejects(controller.createEmpty(fresh),/Schema failed/);
    assert.equal(loadConnection(directory,encryption),undefined);
    assert.equal(fs.readFileSync(environment,'utf8'),'PORT=4000\nJWT_SECRET=keep-secret\nDATABASE_URL=previous\n');
    fail=false;const pending=controller.createEmpty(fresh);
    await assert.rejects(controller.import(input),/already running/);
    finish();await pending;
    assert.equal(controller.completedMode,'empty');
    assert.equal(loadConnection(directory,encryption),connectionUrl(input));
    assert.ok(fs.readFileSync(environment,'utf8').includes('JWT_SECRET=keep-secret'));
    assert.ok(fs.readFileSync(environment,'utf8').includes(connectionUrl(input)));
  } finally {fs.rmSync(directory,{recursive:true,force:true});}
});
