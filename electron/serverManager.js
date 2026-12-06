const { app, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");
const { fork } = require("child_process");
const {loadConnection} = require('./databaseSetup');

let serverProcess = null;
let isStarting = false;
let stopping;
let restarting;

function getServerScriptPath() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, "server", "dist", "index.js") : null,
    process.resourcesPath ? path.join(process.resourcesPath, "app.asar.unpacked", "server", "dist", "index.js") : null,
    app.isPackaged ? path.join(app.getAppPath().replace(/app\.asar$/, "app.asar.unpacked"), "server", "dist", "index.js") : null,
    path.join(__dirname, "..", "server", "dist", "index.js"),
    path.join(app.getAppPath(), "server", "dist", "index.js"),
    process.resourcesPath ? path.join(process.resourcesPath, "app.asar", "server", "dist", "index.js") : null
  ].filter(Boolean);

  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch (_) {}
  }
  return candidates[candidates.length - 1] || path.join(__dirname, "../server/dist/index.js");
}

function isServerRunning() {
  return serverProcess !== null;
}

function getDatabaseConnectionOptions() {
  const saved = loadConnection(app.getPath('userData'), safeStorage);
  const serverRoot = path.dirname(path.dirname(getServerScriptPath()));
  const candidates = [path.join(path.dirname(process.execPath), '.env'), path.join(serverRoot, '.env'), path.join(serverRoot, 'server', '.env'), path.join(serverRoot, 'dist', '.env')];
  const file = candidates.find(candidate => fs.existsSync(candidate));
  const env = {...(file ? require('dotenv').parse(fs.readFileSync(file)) : {}), ...process.env};
  let connectionString = (saved || env.DATABASE_URL || '').trim().replace(/^DATABASE_URL=/, '').trim().replace(/^["']+|["']+$/g, '');
  connectionString ||= 'postgres://postgres:admin123@localhost:5432/chms_db';
  const remote = connectionString.includes('supabase') || connectionString.includes('render') || connectionString.includes('sslmode=require') || env.DB_SSL === 'true';
  return {connectionString, ssl:remote ? {rejectUnauthorized:false} : undefined};
}

function startBackendServer(isDev) {
  // If in dev mode and dev server is already running outside Electron, we don't need to double-spawn
  if (isServerRunning() || isStarting) {
    console.log("[ServerManager] Backend server process is already running.");
    return serverProcess;
  }

  const scriptPath = getServerScriptPath();
  if (!fs.existsSync(scriptPath)) {
    console.warn("[ServerManager] Backend server script not found at:", scriptPath);
    return;
  }

  isStarting = true;
  console.log("[ServerManager] Starting Master PC backend server from:", scriptPath);

  try {
    const serverCwd = path.dirname(path.dirname(scriptPath)); // server root directory
    
    // Ensure child node process can find modules inside app.asar and resources
    const asarNodeModules = path.join(process.resourcesPath || "", "app.asar", "node_modules");
    const unpackedNodeModules = path.join(process.resourcesPath || "", "app.asar.unpacked", "node_modules");
    const appNodeModules = path.join(app.getAppPath(), "node_modules");
    const rootNodeModules = path.join(__dirname, "..", "node_modules");

    const nodePathList = [
      asarNodeModules,
      unpackedNodeModules,
      appNodeModules,
      rootNodeModules,
      process.env.NODE_PATH
    ].filter(Boolean).join(path.delimiter);

    const database = getDatabaseConnectionOptions();

    serverProcess = fork(scriptPath, [], {
      cwd: fs.existsSync(serverCwd) ? serverCwd : undefined,
      env: {
        ...process.env,
        DATABASE_URL:database.connectionString,
        DB_SSL:database.ssl ? 'true' : 'false',
        ELECTRON_RUN_AS_NODE: "1",
        DPC_RECOVERY_DIRECTORY: path.join(app.getPath('userData'), 'recovery'),
        NODE_PATH: nodePathList,
        PORT: process.env.PORT || "4000",
        NODE_ENV: isDev ? "development" : "production",
        // A database selected in local setup takes precedence over bundled defaults.
        JWT_SECRET: process.env.JWT_SECRET || "chms_super_secure_jwt_secret_key_2026"
      },
      stdio: ["ignore", "pipe", "pipe", "ipc"]
    });

    if (serverProcess.stdout) {
      serverProcess.stdout.on("data", (data) => {
        console.log(`[Backend Server] ${data.toString().trim()}`);
      });
    }

    if (serverProcess.stderr) {
      serverProcess.stderr.on("data", (data) => {
        console.error(`[Backend Server ERR] ${data.toString().trim()}`);
      });
    }

    const child = serverProcess;
    child.on('error', () => { console.error('[ServerManager] Backend process could not start.'); });
    child.on("exit", (code, signal) => {
      console.log(`[ServerManager] Backend process exited. Code: ${code}, Signal: ${signal}`);
      if (serverProcess === child) serverProcess = null;
      isStarting = false;
    });

    isStarting = false;
    return child;
  } catch (err) {
    console.error("[ServerManager] Failed to spawn backend server process:", err);
    isStarting = false;
  }
}

function stopBackendServer() {
  if (stopping) return stopping;
  const child = serverProcess;
  if (!child) return Promise.resolve();
  stopping = new Promise((resolve, reject) => {
    let force, deadline;
    const exited = () => { clearTimeout(force); clearTimeout(deadline); resolve(); };
    child.once('exit', exited);
    force = setTimeout(() => { try { child.kill('SIGKILL'); } catch (_) {} }, 3000);
    deadline = setTimeout(() => {
      child.removeListener('exit', exited);
      reject(new Error('The previous backend did not stop. Restart was cancelled; please close the Master PC app completely.'));
    }, 8000);
    try {
      if (child.connected) child.send({type:'SHUTDOWN'}, () => {});
      else child.kill('SIGTERM');
    } catch (_) { try { child.kill('SIGTERM'); } catch (_) {} }
  }).finally(() => { stopping = undefined; });
  return stopping;
}

function restartBackendServer(isDev) {
  if (restarting) return restarting;
  restarting = (async () => {
    await stopBackendServer();
    const child = startBackendServer(isDev);
    if (!child) throw new Error('The backend could not start. Rebuild the server or reinstall the app.');
    const database = decodeURIComponent(new URL(getDatabaseConnectionOptions().connectionString).pathname.slice(1));
    await new Promise((resolve, reject) => {
      const finish = error => {
        clearTimeout(deadline);
        child.removeListener('message', message);
        child.removeListener('error', failed);
        child.removeListener('exit', failed);
        error ? reject(error) : resolve();
      };
      const failed = () => finish(new Error('Backend startup failed. Check the server log and the saved database connection, then retry.'));
      const message = value => {
        if (value?.type === 'BACKEND_START_FAILED') return failed();
        if (value?.type === 'BACKEND_READY') finish(value.database === database ? undefined : new Error('The backend opened a different database. Restart was not completed.'));
      };
      const deadline = setTimeout(() => finish(new Error('The backend is still starting. Wait for database initialization to finish, then retry.')), 120000);
      child.on('message', message);child.once('error', failed);child.once('exit', failed);
    });
  })().finally(() => { restarting = undefined; });
  return restarting;
}

module.exports = {
  startBackendServer,
  stopBackendServer,
  restartBackendServer,
  isServerRunning,
  getDatabaseConnectionOptions
};
