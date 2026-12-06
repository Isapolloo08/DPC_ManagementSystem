const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const {EventEmitter} = require('node:events');
const {once} = require('node:events');
const {fork} = require('node:child_process');
const {saveConnection} = require('./databaseSetup');

test('restart waits for old backend exit, starts with the saved database, then waits for backend readiness', async () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'dpc-restart-'));
  const encryption={isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from(value),decryptString:value=>value.toString()};
  const children=[];
  const timers=[];
  const main={exports:{}};
  const context={module:main,__dirname,URL,console:{log(){},warn(){},error(){}},
    setTimeout:callback=>{timers.push(callback);return timers.length;},clearTimeout(){},
    process:{env:{},execPath:process.execPath},
    require:name=>{
      if(name==='electron')return {app:{getPath:()=>directory,getAppPath:()=>path.join(__dirname,'..'),isPackaged:false},safeStorage:encryption};
      if(name==='child_process')return {fork:(_script,_args,options)=>{
        const child=new EventEmitter();child.options=options;child.connected=true;child.send=()=>{};
        child.kill=()=>{child.killed=true;return true;};children.push(child);return child;
      }};
      if(name==='fs')return {...fs,existsSync:file=>file.endsWith(path.join('dist','index.js')) || fs.existsSync(file)};
      return require(name);
    }};
  try {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'serverManager.js'),'utf8'),context);
    main.exports.startBackendServer(false);
    saveConnection(directory,encryption,'postgres://postgres:fixture@localhost:5432/custom_dpc');
    const pending=main.exports.restartBackendServer(false);
    assert.equal(typeof pending?.then,'function','restart must return an awaitable backend operation');
    assert.equal(main.exports.restartBackendServer(false),pending,'concurrent restart requests share one operation');
    assert.equal(children.length,1,'replacement must not start while old backend owns the port');
    children[0].emit('exit',0,null);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(children.length,2);
    assert.equal(new URL(children[1].options.env.DATABASE_URL).pathname,'/custom_dpc');
    let done=false;pending.then(()=>{done=true;});
    await Promise.resolve();assert.equal(done,false,'UI must wait for actual database initialization');
    children[1].emit('message',{type:'BACKEND_READY',database:'custom_dpc'});
    await pending;
    assert.equal(done,true);
    assert.equal(main.exports.isServerRunning(),true);
    const failedRestart=main.exports.restartBackendServer(false);
    const rejected=assert.rejects(failedRestart,/Backend startup failed/);
    children[1].emit('exit',0,null);
    await new Promise(resolve=>setImmediate(resolve));
    children[2].emit('message',{type:'BACKEND_START_FAILED'});
    await rejected;
    const mismatchedRestart=main.exports.restartBackendServer(false);
    const mismatch=assert.rejects(mismatchedRestart,/different database/);
    children[2].emit('exit',0,null);
    await new Promise(resolve=>setImmediate(resolve));
    children[3].emit('message',{type:'BACKEND_READY',database:'chms_db'});
    await mismatch;
    const timedRestart=main.exports.restartBackendServer(false);
    const timeout=assert.rejects(timedRestart,/still starting/);
    children[3].emit('exit',0,null);
    await new Promise(resolve=>setImmediate(resolve));
    timers.at(-1)();
    await timeout;
    const stuckRestart=main.exports.restartBackendServer(false);
    const stuck=assert.rejects(stuckRestart,/previous backend did not stop/);
    const count=children.length;
    timers.at(-1)();
    await stuck;
    assert.equal(children.length,count,'must not fork a replacement if old backend never exits');
  } finally {fs.rmSync(directory,{recursive:true,force:true});}
});

test('real backend child exits before replacement and replacement confirms the new database', async () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'dpc-real-restart-'));
  const encryption={isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from(value),decryptString:value=>value.toString()};
  const fixture=path.join(directory,'backend.cjs');
  fs.writeFileSync(fixture,`const net=require('node:net');
    const server=net.createServer();
    server.listen(0,'127.0.0.1',()=>process.send({type:'BACKEND_READY',database:new URL(process.env.DATABASE_URL).pathname.slice(1)}));
    process.on('message',msg=>{if(msg.type==='SHUTDOWN')setTimeout(()=>server.close(()=>process.exit(0)),75);});`);
  const children=[];
  const main={exports:{}};
  const context={module:main,__dirname,URL,setTimeout,clearTimeout,console:{log(){},warn(){},error(){}},
    process:{env:{DATABASE_URL:'postgres://postgres:fixture@localhost:5432/old_database'},execPath:process.execPath},
    require:name=>{
      if(name==='electron')return {app:{getPath:()=>directory,getAppPath:()=>path.join(__dirname,'..'),isPackaged:false},safeStorage:encryption};
      if(name==='child_process')return {fork:(_script,_args,options)=>{
        if(children.length)assert.notEqual(children.at(-1).exitCode,null,'old child must have exited before fork');
        const child=fork(fixture,[],{...options,execPath:process.execPath});children.push(child);return child;
      }};
      if(name==='fs')return {...fs,existsSync:file=>file.endsWith(path.join('dist','index.js')) || fs.existsSync(file)};
      return require(name);
    }};
  try {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'serverManager.js'),'utf8'),context);
    main.exports.startBackendServer(true);
    await once(children[0],'message');
    saveConnection(directory,encryption,'postgres://postgres:fixture@localhost:5432/new_custom_database');
    await main.exports.restartBackendServer(true);
    assert.equal(children.length,2);
    assert.notEqual(children[0].pid,children[1].pid);
    assert.equal(children[0].exitCode,0);
    await main.exports.stopBackendServer();
    assert.equal(children[1].exitCode,0);
  } finally {
    for(const child of children)if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}
    fs.rmSync(directory,{recursive:true,force:true});
  }
});

test('backend startup and status use the same database selected in the modal ahead of a stale DATABASE_URL', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'dpc-server-choice-'));
  const encryption = {isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from(value),decryptString:value=>value.toString()};
  const selected = 'postgres://postgres:fixture@localhost:5432/chms_db111';
  saveConnection(directory,encryption,selected);
  let invocation;
  const main = {exports:{}};
  const root = path.join(__dirname,'..');
  const context = {
    module:main, __dirname, console:{log(){},warn(){},error(){}}, setTimeout,
    process:{env:{DATABASE_URL:'postgres://postgres:old@localhost:5432/chms_db'},execPath:process.execPath},
    require:name=>{
      if(name==='electron')return {app:{getPath:()=>directory,getAppPath:()=>root,isPackaged:false},safeStorage:encryption};
      if(name==='child_process')return {fork:(script,args,options)=>{invocation=options;return new EventEmitter();}};
      if(name==='fs')return {...fs,existsSync:file=>file.endsWith(path.join('dist','index.js')) || fs.existsSync(file)};
      return require(name);
    }
  };
  try {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'serverManager.js'),'utf8'),context);
    assert.equal(main.exports.getDatabaseConnectionOptions().connectionString,selected);
    main.exports.startBackendServer(false);
    assert.equal(invocation.env.DATABASE_URL,selected);
    assert.equal(new URL(invocation.env.DATABASE_URL).pathname,'/chms_db111');
  } finally {fs.rmSync(directory,{recursive:true,force:true});}
});
