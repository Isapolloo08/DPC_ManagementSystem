const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');

function validateConnection(input, {requireTrustedBackup = true} = {}) {
  if (!input || !['localhost', '127.0.0.1', '::1'].includes(input.host)) throw new Error('Use the local PostgreSQL server on the Master PC.');
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) throw new Error('Enter a port between 1 and 65535.');
  if (typeof input.database !== 'string' || !/^[a-z][a-z0-9_]{0,62}$/.test(input.database) || ['postgres','template0','template1'].includes(input.database)) throw new Error('Use a new database name with lowercase letters, numbers, and underscores, starting with a letter.');
  if (typeof input.username !== 'string' || !input.username.trim() || input.username.startsWith('-') || input.username.length > 128 || /[\r\n\0]/.test(input.username)) throw new Error('Enter a PostgreSQL username.');
  if (typeof input.password !== 'string' || !input.password || input.password.length > 1024 || /[\r\n\0]/.test(input.password)) throw new Error('Enter the PostgreSQL password.');
  if (requireTrustedBackup && input.trusted !== true) throw new Error('Confirm that this backup comes from a trusted source.');
  return {host:input.host, port:input.port, database:input.database, username:input.username, password:input.password};
}

function connectionUrl(input) {
  const host = input.host === '::1' ? '[::1]' : input.host;
  // Encode apostrophes too: dotenv values may be enclosed in single quotes.
  const encode = value => encodeURIComponent(value).replace(/'/g, '%27');
  return `postgres://${encode(input.username)}:${encode(input.password)}@${host}:${input.port}/${input.database}`;
}

function configPath(directory) { return path.join(directory, 'database-connection.json'); }
function saveConnection(directory, encryption, url) {
  if (!encryption.isEncryptionAvailable()) throw new Error('Windows credential encryption is unavailable. Restart Windows and try again.');
  fs.mkdirSync(directory, {recursive:true});
  const target = configPath(directory);
  const temporary = `${target}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify({version:1, connection:encryption.encryptString(url).toString('base64')}), {mode:0o600});
    fs.renameSync(temporary, target);
  } finally { fs.rmSync(temporary, {force:true}); }
}
function loadConnection(directory, encryption) {
  const target = configPath(directory);
  if (!fs.existsSync(target)) return undefined;
  const config = JSON.parse(fs.readFileSync(target, 'utf8'));
  if (config.version !== 1 || typeof config.connection !== 'string' || !encryption.isEncryptionAvailable()) throw new Error('Saved database configuration could not be opened. Use Ctrl+D to configure it again.');
  return encryption.decryptString(Buffer.from(config.connection, 'base64'));
}

function importFailure(output) {
  if (/already exists/.test(output)) return 'That database already exists. Choose a new name. Existing data was not replaced.';
  if (/Install PostgreSQL|Cannot find .*\.exe/.test(output)) return 'PostgreSQL command-line tools were not found. Install PostgreSQL with Command Line Tools, then reopen this modal.';
  if (/password authentication failed|no password supplied/.test(output)) return 'PostgreSQL rejected the username or password. Check the credentials and retry with a new database name if one was created.';
  if (/connection .*failed|could not connect|Connection refused/.test(output)) return 'Cannot connect to local PostgreSQL. Check that its Windows service is running and the port is correct.';
  if (/required DPC tables are missing/.test(output)) return 'The backup does not contain the required DPC tables. The active database connection was not changed.';
  if (/unsupported version|version mismatch/.test(output)) return 'This backup needs a compatible PostgreSQL version. Install the same or a newer version of its command-line tools.';
  return 'Import failed. Check the backup format and PostgreSQL version. A newly created database is retained for inspection; retry with a new name. The active connection was not changed.';
}

function runImport({scriptPath, backupFile, connection, envFiles = [], onProgress = () => {}, spawnImpl = spawn}) {
  return new Promise((resolve, reject) => {
    // User values travel in a child-only environment, never as shell code or command-line arguments.
    const command = `$ErrorActionPreference='Stop'; try { $setupRequest=ConvertFrom-Json $env:DPC_DATABASE_IMPORT; $setupArgs=@{NoPrompt=$true; BackupFile=$setupRequest.backupFile; Database=$setupRequest.database; DatabaseHost=$setupRequest.host; Port=[int]$setupRequest.port; Username=$setupRequest.username; Password=(ConvertTo-SecureString $setupRequest.password -AsPlainText -Force); EnvFile=@($setupRequest.envFiles)}; & $env:DPC_DATABASE_IMPORT_SCRIPT @setupArgs; exit $LASTEXITCODE } catch { Write-Output 'Setup stopped'; exit 1 }`;
    const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const child = spawnImpl(executable, ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command', command], {
      windowsHide:true, shell:false, stdio:['ignore','pipe','pipe'],
      env:{...process.env, DPC_DATABASE_IMPORT_SCRIPT:scriptPath, DPC_DATABASE_IMPORT:JSON.stringify({...connection, backupFile, envFiles})}
    });
    let output = '';
    const consume = data => {
      const chunk = data.toString();
      output = (output + chunk).slice(-16384);
      if (chunk.includes('Database created.')) onProgress('restoring');
      if (chunk.includes('DPC core tables verified.')) onProgress('saving');
    };
    child.stdout.on('data', consume);
    child.stderr.on('data', consume);
    child.once('error', () => reject(new Error('Windows PowerShell could not start. Check your Windows installation.')));
    child.once('close', code => code === 0 ? resolve() : reject(new Error(importFailure(output))));
  });
}

function runEmptySetup({bootstrapPath, connection, nodePath, onProgress = () => {}, spawnImpl = spawn}) {
  if (!fs.existsSync(bootstrapPath)) return Promise.reject(new Error('Database setup files are missing. Build the server or reinstall the app.'));
  return new Promise((resolve,reject) => {
    const child = spawnImpl(process.execPath,[bootstrapPath],{
      windowsHide:true,shell:false,stdio:['ignore','pipe','pipe'],
      env:{...process.env,ELECTRON_RUN_AS_NODE:'1',DATABASE_URL:connectionUrl(connection),DB_SSL:'false',NODE_PATH:nodePath || process.env.NODE_PATH || ''}
    });
    let output='';
    const consume=data=>{
      output=(output+data.toString()).slice(-16384);
      if(output.includes('DPC_SETUP_STAGE:initializing'))onProgress('initializing');
      if(output.includes('DPC_SETUP_STAGE:saving'))onProgress('saving');
    };
    child.stdout.on('data',consume);child.stderr.on('data',consume);
    child.once('error',()=>reject(new Error('The database setup process could not start.')));
    child.once('close',code=>{
      if(code===0)return resolve();
      const message=output.includes('DPC_SETUP_ERROR:EXISTS')?'That database already exists. Choose a new name. Existing data was not replaced.'
        :output.includes('DPC_SETUP_ERROR:AUTH')?'PostgreSQL rejected the username or password.'
        :output.includes('DPC_SETUP_ERROR:CONNECTION')?'Cannot connect to PostgreSQL. Check its Windows service and port.'
        :output.includes('DPC_SETUP_ERROR:PERMISSION')?'This PostgreSQL user needs permission to create a database.'
        :'Could not initialize all system tables. The active connection was not changed. A newly created database is retained for inspection; retry with a new name after checking the installation.';
      reject(new Error(message));
    });
  });
}

function saveDevelopmentConnections(files = [], url) {
  for (const file of files) {
    const content=fs.existsSync(file)?fs.readFileSync(file,'utf8'):'';
    const assignment=`DATABASE_URL='${url}'`;
    const next=/^[ \t]*(?:export[ \t]+)?DATABASE_URL[ \t]*=/m.test(content)
      ?content.replace(/^[ \t]*(?:export[ \t]+)?DATABASE_URL[ \t]*=.*$/gm,()=>assignment)
      :`${content.trimEnd()}\n${assignment}\n`;
    fs.writeFileSync(file,next,{mode:0o600});
  }
}

// The selected path stays in the main process; renderer requests cannot choose an arbitrary file.
function createSetupController({chooseFile, run = runImport, runEmpty = runEmptySetup, directory, encryption, scriptPath, bootstrapPath, nodePath, envFiles, isMaster, onProgress}) {
  let backupFile;
  let busy = false;
  let imported = false;
  let completedMode;
  let completedDatabase;
  async function setup(input,mode) {
    if (busy) throw new Error('A database setup is already running.');
    if (!isMaster()) throw new Error('Database setup is available on the Master PC. Switch to Master mode using Ctrl+P first.');
    if (imported) throw new Error('Restart the app to use the database that was just prepared.');
    const connection = validateConnection(input,{requireTrustedBackup:mode==='import'});
    if (mode==='import' && !backupFile) throw new Error('Choose a backup file first.');
    if (!encryption.isEncryptionAvailable()) throw new Error('Windows credential encryption is unavailable. Restart Windows and try again.');
    busy = true;
    try {
      onProgress('connecting');
      if(mode==='empty')await runEmpty({bootstrapPath,nodePath,connection,onProgress});
      else await run({scriptPath,backupFile,connection,onProgress});
      const url=connectionUrl(connection);
      try { saveConnection(directory,encryption,url); }
      catch { throw new Error(`The database was prepared, but its connection could not be saved. Check free space and Windows encryption. The database '${connection.database}' is retained; do not create or import into it again.`); }
      imported=true;completedMode=mode;completedDatabase=connection.database;backupFile=undefined;
      try { saveDevelopmentConnections(envFiles,url); }
      catch { return {success:true,database:connection.database,warning:'The connection was saved for the desktop app, but development .env files could not be updated. Use the desktop preview or update the development connection before restarting.'}; }
      return {success:true,database:connection.database};
    } finally { busy=false; }
  }
  return {
    get busy() { return busy; },
    get imported() { return imported; },
    get completedMode() { return completedMode; },
    get completedDatabase() { return completedDatabase; },
    async choose() {
      if (busy) throw new Error('A database import is already running.');
      const selected = await chooseFile();
      if (!selected) return {cancelled:true};
      const stat = fs.statSync(selected);
      if (!stat.isFile() || stat.size === 0 || !/\.(sql|backup|dump)$/i.test(selected)) throw new Error('Choose a non-empty .sql, .backup, or .dump file.');
      backupFile = selected;
      return {cancelled:false, name:path.basename(selected), bytes:stat.size};
    },
    import:input=>setup(input,'import'),
    createEmpty:input=>setup(input,'empty')
  };
}

module.exports = {validateConnection, connectionUrl, saveConnection, loadConnection, runImport, runEmptySetup, createSetupController};
