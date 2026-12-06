import {useEffect, useRef, useState} from 'react';
import {CheckCircle2, Database, FileArchive, FolderOpen, ShieldCheck, X} from 'lucide-react';
import {Button} from './Button';
import {ViewportOverlay} from './ViewportOverlay';
import {useDialogFocus} from '../../hooks/useDialogFocus';
import type {DatabaseSetupStatus} from '../../electron';

export function DatabaseImportModal({isOpen,onClose}:{isOpen:boolean;onClose:()=>void}) {
  return isOpen ? <DatabaseImportDialog onClose={onClose}/> : null;
}

const stages:Record<string,string> = {
  connecting:'Connecting to the selected PostgreSQL database…',
  restoring:'Importing records and checking the DPC tables…',
  initializing:'Creating system tables, roles, and required settings…',
  saving:'Saving the connection on this PC…'
};

function DatabaseImportDialog({onClose}:{onClose:()=>void}) {
  const panel = useRef<HTMLDivElement>(null);
  const bridge = window.electronAPI;
  const [status,setStatus] = useState<DatabaseSetupStatus | null>(null);
  const [checking,setChecking] = useState(true);
  const [testing,setTesting] = useState(false);
  const [connectionMessage,setConnectionMessage] = useState('');
  const [mode,setMode] = useState<'empty'|'import'>('empty');
  const [file,setFile] = useState<{name:string;bytes:number} | null>(null);
  const [host,setHost] = useState('localhost');
  const [port,setPort] = useState('5432');
  const [database,setDatabase] = useState('chms_db');
  const [username,setUsername] = useState('postgres');
  const [password,setPassword] = useState('');
  const [trusted,setTrusted] = useState(false);
  const [picking,setPicking] = useState(false);
  const [importing,setImporting] = useState(false);
  const [restarting,setRestarting] = useState(false);
  const [completed,setCompleted] = useState(false);
  const [error,setError] = useState('');
  const [warning,setWarning] = useState('');
  const [stage,setStage] = useState('connecting');
  const busy = picking || importing || restarting || testing;
  const submitting = useRef(false);
  useDialogFocus(panel,onClose,busy);

  useEffect(() => { setConnectionMessage(''); setError(''); }, [host,port,database,username,password,mode]);

  const checkConnection = async () => {
    if (!bridge?.checkDatabaseConnection || busy) return;
    setTesting(true); setError(''); setConnectionMessage('');
    try {
      const result = await bridge.checkDatabaseConnection({host,port:Number(port),database,username,password});
      if (result.error) setError(result.error);
      else setConnectionMessage(result.state === 'exists'
        ? 'PostgreSQL accepted the connection. This database already exists; choose a new name for setup. Existing data will be kept.'
        : 'PostgreSQL accepted the connection. This database does not exist yet and can be set up.');
    } catch { setError('Could not check PostgreSQL. Check its service and try again.'); }
    finally { setTesting(false); }
  };

  useEffect(() => {
    let active = true;
    if (!bridge?.getDatabaseSetupStatus) { setChecking(false); return; }
    bridge.getDatabaseSetupStatus().then(value => {
      if (active) {
        setStatus(value); setCompleted(value.pendingRestart); if(value.pendingMode)setMode(value.pendingMode);
        if(value.pendingDatabase)setDatabase(value.pendingDatabase);
        if(value.defaults) {
          setHost(value.defaults.host); setPort(String(value.defaults.port)); setDatabase(value.defaults.database); setUsername(value.defaults.username);
        }
      }
    }).catch(() => { if (active) setError('Could not check this PC. Close the modal and try again.'); })
      .finally(() => { if (active) setChecking(false); });
    const unsubscribe = bridge.onDatabaseImportProgress?.(value => { if (active && stages[value]) setStage(value); });
    return () => { active = false; unsubscribe?.(); };
  },[]);

  const chooseFile = async () => {
    if (!bridge?.chooseDatabaseBackup || picking) return;
    setPicking(true); setError('');
    try {
      const chosen = await bridge.chooseDatabaseBackup();
      if (chosen.error) setError(chosen.error);
      else if (!chosen.cancelled && chosen.name && chosen.bytes) { setFile({name:chosen.name,bytes:chosen.bytes}); setTrusted(false); }
    } catch { setError('The file picker could not open. Please try again.'); }
    finally { setPicking(false); }
  };

  const startImport = async (event:React.FormEvent) => {
    event.preventDefault();
    if (submitting.current || (mode==='import' && (!bridge?.importDatabase || !file)) || (mode==='empty' && !bridge?.createEmptyDatabase)) return;
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(database) || ['postgres','template0','template1'].includes(database)) {
      setError('Use a database name with lowercase letters, numbers, and underscores, starting with a letter.'); return;
    }
    submitting.current = true; setImporting(true); setError(''); setStage('connecting');
    try {
      const input={host,port:Number(port),database,username,password};
      if (bridge?.checkDatabaseConnection) {
        const checked = await bridge.checkDatabaseConnection(input);
        if (checked.state !== 'missing') {
          setError(checked.error || 'That database already exists. Choose a new name. Existing data was not replaced.');
          return;
        }
      }
      const result = mode==='empty' ? await bridge!.createEmptyDatabase!(input) : await bridge!.importDatabase!({...input,trusted});
      if (!result.success) setError(result.error || 'Database setup could not complete. Please try again.');
      else { setCompleted(true); setPassword(''); setWarning(result.warning || ''); }
    } catch { setError('Database setup was interrupted. Check the new database before retrying with another name.'); }
    finally { submitting.current = false; setImporting(false); }
  };

  const restart = async () => {
    if (!bridge?.restartAfterDatabaseImport || restarting) return;
    setRestarting(true); setError('');
    try {
      const result = await bridge.restartAfterDatabaseImport();
      if (!result.success) { setError(result.error || 'The backend could not restart. Check the server log and try again.'); setRestarting(false); }
      else { localStorage.removeItem('chms_token'); window.location.reload(); }
    } catch { setError('The backend restart was interrupted. Check the server log and try again.'); setRestarting(false); }
  };

  const canImport = Boolean(status?.available && status.isMaster && (mode!=='import' || (file && trusted)) && password && username.trim() && !busy && !checking);
  return <ViewportOverlay className="z-[110] flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-sm">
    <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="database-import-title" aria-describedby="database-import-description" tabIndex={-1}
      data-modal-panel className="bg-white border border-indigo-100 rounded-3xl shadow-2xl w-full max-w-xl flex flex-col max-h-[calc(100dvh-2rem)] overflow-hidden text-charcoal">
      <div className="p-5 sm:p-6 border-b border-indigo-100 flex items-start gap-3">
        <span className="p-2.5 rounded-xl bg-indigo-50 text-indigo"><Database aria-hidden="true" className="w-5 h-5"/></span>
        <div className="flex-1 min-w-0"><h2 id="database-import-title" className="text-lg font-semibold text-indigo-950">Database setup</h2>
          <p id="database-import-description" className="text-xs text-muted mt-1">Create a database or restore a backup on this Master PC.</p></div>
        <Button variant="ghost" size="icon" aria-label="Close database setup" disabled={busy} onClick={onClose}><X aria-hidden="true" className="w-5 h-5"/></Button>
      </div>
      <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
        {error && <p role="alert" className="text-sm rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-700">{error}</p>}
        {warning && <p role="alert" className="text-sm rounded-xl border border-amber-200 bg-amber-50 p-3 text-charcoal">{warning}</p>}
        {checking ? <p role="status" className="text-sm text-muted">Checking this PC…</p>
          : !status?.available ? <p className="text-sm text-muted">Open the Windows desktop app to set up a database. Press Ctrl+D there to continue.</p>
          : !status.isMaster ? <p className="text-sm text-muted">This PC is in Client mode. Set up the database on the Master PC, or use Ctrl+P to switch this PC to Master mode first.</p>
          : completed ? <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-2xl border border-sage-200 bg-sage-50 p-4"><CheckCircle2 aria-hidden="true" className="w-5 h-5 text-sage-700 shrink-0"/>
              <div><h3 className="font-semibold text-indigo-950">{mode==='empty'?'Empty database created':'Database imported'}</h3><p className="text-sm text-muted mt-1">The DPC tables were verified and the connection was saved on this PC.</p></div></div>
            <p className="text-sm font-medium text-indigo">Selected database: {database}</p>
            <p className="text-sm text-muted">{mode==='empty'?'Restart the app, then create your first Admin account on the initial setup screen.':'Restart the app to use the imported database, then sign in with an account from the backup.'}</p>
            <p className="text-sm text-muted">Restart app stops the old backend, starts it using this database, and reloads the app after the database is ready.</p>
            {restarting && <p role="status" className="text-sm text-indigo">Restarting backend and preparing the selected database…</p>}
            <div className="flex justify-end gap-2"><Button disabled={busy} onClick={onClose}>Later</Button>
              <Button variant="primary" pending={restarting} onClick={() => void restart()}>Restart app</Button></div>
          </div> : <form onSubmit={startImport} className="space-y-5">
            <fieldset disabled={busy} className="space-y-4 min-w-0">
              <legend className="sr-only">Database setup settings</legend>
              <div role="radiogroup" aria-label="Setup method" className="grid grid-cols-2 gap-2">
                {([['empty','Start fresh'],['import','Import backup']] as const).map(([value,label])=><label key={value} className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm cursor-pointer ${mode===value?'border-indigo bg-indigo-50 text-indigo':'border-indigo-100 text-muted'}`}><input type="radio" name="database-setup-method" value={value} checked={mode===value} onChange={()=>{setMode(value);setError('');}} className="accent-indigo"/>{label}</label>)}
              </div>
              {mode==='empty' ? <div className="rounded-2xl border border-indigo-100 bg-slate-50 p-4 space-y-2"><h3 className="text-sm font-semibold text-indigo-950">Create an empty database</h3><p className="text-xs text-muted">Automatically creates the tables for this version of DPC, plus required roles, ministries, dropdowns, and settings.</p><p className="text-xs text-muted">No members, events, attendance, sample accounts, or pre-filled schedules. No backup file needed.</p></div> : <div className="rounded-2xl border border-indigo-100 p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-indigo-950"><FileArchive aria-hidden="true" className="w-4 h-4"/>PostgreSQL backup</div>
                {file ? <p className="text-sm break-all"><span>{file.name}</span><span className="block text-xs text-muted mt-1">{(file.bytes / 1024 / 1024).toLocaleString(undefined,{maximumFractionDigits:1})} MB</span></p>
                  : <p className="text-xs text-muted">Choose a .sql, .backup, or .dump file from your previous Master PC.</p>}
                <Button pending={picking} onClick={() => void chooseFile()}><FolderOpen aria-hidden="true" className="w-4 h-4"/>{file ? 'Change backup file' : 'Choose backup file'}</Button>
                <p className="text-xs text-muted">For an app JSON backup, use Settings → Backup & Data Management → Restore.</p>
              </div>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="ui-field space-y-1.5"><span>PostgreSQL host</span><select className="ui-input" value={host} onChange={e=>setHost(e.target.value)}><option>localhost</option><option>127.0.0.1</option><option>::1</option></select></label>
                <label className="ui-field space-y-1.5"><span>Port</span><input className="ui-input" type="number" min="1" max="65535" required value={port} onChange={e=>setPort(e.target.value)}/></label>
              </div>
              <div className="space-y-1.5"><label htmlFor="database-import-name" className="ui-field">New database name</label><input id="database-import-name" aria-describedby="database-import-name-help" className="ui-input" required maxLength={63} value={database} onChange={e=>setDatabase(e.target.value)} spellCheck={false} autoCapitalize="none"/>
                <p id="database-import-name-help" className="text-xs text-muted">Existing database names are refused. Use lowercase letters, numbers, and underscores.</p></div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="ui-field space-y-1.5"><span>PostgreSQL username</span><input className="ui-input" autoComplete="off" required maxLength={128} value={username} onChange={e=>setUsername(e.target.value)} spellCheck={false}/></label>
                <label className="ui-field space-y-1.5"><span>PostgreSQL password</span><input className="ui-input" type="password" autoComplete="off" required maxLength={1024} value={password} onChange={e=>setPassword(e.target.value)}/></label>
              </div>
              {bridge?.checkDatabaseConnection && <Button disabled={!password || !username.trim() || !database || !Number.isInteger(Number(port)) || Number(port)<1 || Number(port)>65535} pending={testing} onClick={() => void checkConnection()}>Check connection</Button>}
              {connectionMessage && <p role="status" className="text-sm text-indigo">{connectionMessage}</p>}
              {mode==='import' && <label className="flex items-start gap-2.5 text-xs text-muted cursor-pointer"><input className="mt-0.5 accent-indigo" type="checkbox" checked={trusted} onChange={e=>setTrusted(e.target.checked)}/><span>I trust this backup and want to create a new database on this PC. PostgreSQL backups contain executable commands.</span></label>}
            </fieldset>
            {importing && <div role="status" aria-live="polite" className="rounded-xl border border-indigo-100 bg-indigo-50 p-3 text-sm text-indigo"><p>{stages[stage]}</p><p className="text-xs text-muted mt-1">Setup can take several minutes. Keep the app open.</p></div>}
            <div className="flex justify-end gap-2"><Button disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!canImport} pending={importing}>{mode==='empty'?'Create empty database':'Create & import'}</Button></div>
          </form>}
      </div>
      <div className="px-5 sm:px-6 py-3 border-t border-indigo-100 bg-slate-50 flex items-center justify-between gap-3 text-xs text-muted">
        <span className="flex items-center gap-1.5"><ShieldCheck aria-hidden="true" className="w-4 h-4 text-sage-700 shrink-0"/>Local Master PC setup</span><kbd className="rounded border border-indigo-100 bg-white px-2 py-0.5 whitespace-nowrap">Ctrl+D</kbd>
      </div>
    </div>
  </ViewportOverlay>;
}
