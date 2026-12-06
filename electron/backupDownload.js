const {createWriteStream} = require('node:fs');
const {rename,unlink} = require('node:fs/promises');
const {dirname,join} = require('node:path');
const {Readable,Transform} = require('node:stream');
const {pipeline} = require('node:stream/promises');
const {randomUUID,createHash} = require('node:crypto');

// Keep password and token out of logs and prevent redirects from forwarding them.
async function downloadBackup({url,token,password,year,filePath,signal,fetchImpl=fetch}) {
  const partial=join(dirname(filePath),`.dpc-backup-${randomUUID()}.partial`);
  try {
    const response=await fetchImpl(url,{method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({year:year||'all',password})});
    if(!response.ok) {
      // Error bodies are small; never buffer the successful backup response.
      let text='';
      if(response.body)for await(const chunk of Readable.fromWeb(response.body)){text+=chunk.toString();if(text.length>65536)break;}
      let message;try{message=JSON.parse(text).error;}catch{}
      throw new Error(typeof message==='string'?message:`Backup export failed (${response.status}).`);
    }
    if(!response.body||!response.headers.get('content-type')?.includes('application/json'))throw new Error('The server did not return a JSON backup.');
    const digest=createHash('sha256');let bytes=0;
    const meter=new Transform({transform(chunk,encoding,callback){digest.update(chunk);bytes+=chunk.length;callback(null,chunk);}});
    await pipeline(Readable.fromWeb(response.body),meter,createWriteStream(partial,{flags:'wx',mode:0o600}),{signal});
    const expected=response.headers.get('x-backup-sha256');
    if(expected&&digest.digest('hex')!==expected)throw new Error('Backup verification failed. The file was not saved; please retry.');
    signal?.throwIfAborted();
    await rename(partial,filePath);
    return {bytes};
  } finally {await unlink(partial).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}

function backupServerUrl(raw) {
  const input=(raw||'').trim();
  if(!input)return 'http://127.0.0.1:4000/api/backup/export';
  const base=/^https?:\/\//i.test(input)?input:input.includes(':')?`http://${input}`:/\.(com|org|net|app|io|dev|cloud|page|site)$/i.test(input)?`https://${input}`:`http://${input}:4000`;
  const url=new URL(base.replace(/\/+$/,'')+'/api/backup/export');
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('Invalid configured backup server.');
  return url.toString();
}
module.exports={downloadBackup,backupServerUrl};
