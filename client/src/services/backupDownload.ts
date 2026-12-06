/** Download bytes without parsing/reformatting the backup in the renderer. */
export async function saveBackupExport(apiBase:string,year:number|'all',password:string) {
  const token=localStorage.getItem('chms_token')||'';
  if(window.electronAPI?.saveBackup) {
    const result=await window.electronAPI.saveBackup({year,password,token});
    if(result.error)throw new Error(result.error);
    return {cancelled:result.cancelled,saved:true};
  }
  const response=await fetch(`${apiBase}/backup/export`,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify({year,password})});
  if(!response.ok){let error;try{error=await response.json();}catch{}throw new Error(error?.error||`Backup export failed (${response.status}).`);}
  if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('The server did not return a JSON backup.');
  // Blob bytes are managed by the browser; no large JavaScript object or string.
  const blob=await response.blob();
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;anchor.download=`dpc_backup_${year==='all'?'full':year}_${Date.now()}.json`;
  document.body.appendChild(anchor);anchor.click();anchor.remove();
  // Revoking synchronously can interrupt downloads on some desktop runtimes.
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  return {cancelled:false,saved:false};
}
