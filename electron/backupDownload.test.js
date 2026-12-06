const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mkdtemp,readFile,rm,writeFile,readdir,stat}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const {createServer}=require('node:http');
const {once}=require('node:events');
const {downloadBackup,backupServerUrl}=require('./backupDownload');

test('native save streams a 400 MiB backup without parsing JSON or retaining the response',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'dpc-native-backup-test-'));
  const filePath=join(directory,'backup.json');
  const block=Buffer.from('x'.repeat(1024*1024));const prefix=Buffer.from('{"data":{"notes":"');const suffix=Buffer.from('"}}');
  const hash=createHash('sha256').update(prefix);for(let i=0;i<400;i++)hash.update(block);hash.update(suffix);
  const digest=hash.digest('hex');
  const server=createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    assert.equal(req.headers.authorization,'Bearer fixture-token');assert.deepEqual(JSON.parse(body),{year:'all',password:'fixture-password'});
    res.setHeader('Content-Type','application/json');res.setHeader('X-Backup-SHA256',digest);
    res.write(prefix);for(let i=0;i<400;i++)if(!res.write(block))await once(res,'drain');res.end(suffix);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const result=await downloadBackup({url:`http://127.0.0.1:${server.address().port}/api/backup/export`,year:'all',token:'fixture-token',password:'fixture-password',filePath,signal:new AbortController().signal});
    assert.equal(result.bytes,400*1024*1024+prefix.length+suffix.length);assert.equal((await stat(filePath)).size,result.bytes);
    assert.deepEqual(await readdir(directory),['backup.json']);
    console.log(`Native streaming: ${Math.round(result.bytes/1048576)} MiB saved; JS heap ${Math.round(process.memoryUsage().heapUsed/1048576)} MiB`);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true});}
});
for(const failure of ['password','checksum','stream'])test(`failed ${failure} keeps existing backup and removes partial file`,async()=>{
  const directory=await mkdtemp(join(tmpdir(),'dpc-native-failure-test-'));const filePath=join(directory,'backup.json');await writeFile(filePath,'previous backup');
  const fetchImpl=async()=>failure==='password'?new Response(JSON.stringify({error:'Incorrect account password.'}),{status:400}):failure==='stream'?new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('{'));controller.error(new Error('Transport stopped'));}}),{headers:{'content-type':'application/json'}}):new Response('{"data":{}}',{headers:{'content-type':'application/json','x-backup-sha256':'wrong'}});
  try {
    await assert.rejects(downloadBackup({url:'http://fixture',token:'fixture',password:'fixture',year:'all',filePath,signal:new AbortController().signal,fetchImpl}));
    assert.equal(await readFile(filePath,'utf8'),'previous backup');assert.deepEqual(await readdir(directory),['backup.json']);
  }finally{await rm(directory,{recursive:true,force:true});}
});
test('backup target is derived from the configured server',()=>{
  assert.equal(backupServerUrl(''),'http://127.0.0.1:4000/api/backup/export');
  assert.equal(backupServerUrl('192.168.1.9'),'http://192.168.1.9:4000/api/backup/export');
  assert.equal(backupServerUrl('https://church.example.org'),'https://church.example.org/api/backup/export');
  assert.throws(()=>backupServerUrl('http://user:password@host'));
});
