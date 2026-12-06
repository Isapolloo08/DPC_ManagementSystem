const { app, BrowserWindow, ipcMain, shell, dialog, Menu, protocol, net, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");

// Set canonical app name across development and production
app.name = "DPC Management System";

// Disable GPU sandbox to prevent transparent DWM compositing glitches on Windows
app.commandLine.appendSwitch("disable-gpu-sandbox");

// Register privileged custom scheme 'app://' before app is ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      allowServiceWorkers: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
]);

const { loadServerConfig, saveServerConfig, isMasterMode } = require("./configManager");
const { startBackendServer, stopBackendServer, restartBackendServer, isServerRunning } = require("./serverManager");
const { createOrUpdateTray, destroyTray, getLanIps, isTrayActive } = require("./trayManager");

// In production packaged apps (app.isPackaged = true), isDev is ALWAYS false regardless of environment variables
const isDev = !app.isPackaged && process.env.NODE_ENV === "development";

// Disable Electron developer security warnings in development (due to Vite HMR eval requirements)
if (isDev) {
  process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = "true";
}

// Single-instance lock to prevent multiple conflicting processes in production
if (!isDev) {
  const gotTheLock = app.requestSingleInstanceLock();
  if (!gotTheLock) {
    console.log("[Electron] Another instance of DPC Management System is already running. Quitting duplicate instance.");
    app.quit();
    process.exit(0);
  }
}

let mainWindow = null;
let isQuitting = false;
let backupInProgress = false;
const {downloadBackup,backupServerUrl} = require("./backupDownload");
const {createSetupController, validateConnection, connectionUrl} = require("./databaseSetup");
const {checkDatabase} = require('./databaseCheck');
const {getDatabaseConnectionOptions} = require('./serverManager');
let databaseSetup;
let databaseRestarting = false;
function requireMainWindow(event) {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('Database setup is only available from the main application window.');
  }
}
function getDatabaseSetup() {
  if (!databaseSetup) databaseSetup = createSetupController({
    directory:app.getPath('userData'), encryption:safeStorage,
    scriptPath:app.isPackaged ? path.join(process.resourcesPath,'setup','Import-Database.ps1') : path.join(__dirname,'..','scripts','Import-Database.ps1'),
    bootstrapPath:app.isPackaged ? path.join(process.resourcesPath,'server','dist','db','setup-empty.js') : path.join(__dirname,'..','server','dist','db','setup-empty.js'),
    nodePath:[path.join(app.getAppPath(),'node_modules'),path.join(__dirname,'..','node_modules'),process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
    envFiles:!app.isPackaged ? [path.join(__dirname,'..','.env'),path.join(__dirname,'..','server','.env')] : [],
    isMaster:() => isMasterMode(loadServerConfig().serverIp),
    chooseFile:async () => {
      const result = await dialog.showOpenDialog(mainWindow, {title:'Choose PostgreSQL backup', properties:['openFile'], filters:[{name:'PostgreSQL backup',extensions:['sql','backup','dump']}]});
      return result.canceled ? undefined : result.filePaths[0];
    },
    onProgress:stage => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('database:import-progress', stage); }
  });
  return databaseSetup;
}
let currentServerIp = loadServerConfig().serverIp || "";

// Remove the default Electron menu bar completely (File, Edit, View, Window, Help)
Menu.setApplicationMenu(null);

function getAppIcon() {
  const possibleIcons = [
    path.join(__dirname, "../client/src/assets/icon.ico"),
    path.join(__dirname, "../client/public/favicon.ico"),
    path.join(__dirname, "../client/src/assets/DPC-management-icon.png"),
    path.join(__dirname, "../client/public/DPC-management-icon.png"),
    path.join(__dirname, "../client/dist/DPC-management-icon.png"),
    path.join(app.getAppPath(), "client/src/assets/icon.ico"),
    path.join(app.getAppPath(), "client/src/assets/DPC-management-icon.png"),
    path.join(app.getAppPath(), "client/dist/DPC-management-icon.png"),
    path.join(app.getAppPath(), "client/public/DPC-management-icon.png"),
    path.join(__dirname, "../client/dist/favicon.ico"),
    path.join(app.getAppPath(), "client/dist/favicon.ico")
  ];
  for (const iconPath of possibleIcons) {
    try {
      if (fs.existsSync(iconPath)) return iconPath;
    } catch (_) {}
  }
  return undefined;
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".html": return "text/html; charset=utf-8";
    case ".js":
    case ".mjs": return "text/javascript; charset=utf-8";
    case ".css": return "text/css; charset=utf-8";
    case ".json": return "application/json; charset=utf-8";
    case ".png": return "image/png";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".webp": return "image/webp";
    case ".svg": return "image/svg+xml";
    case ".ico": return "image/x-icon";
    case ".ttf": return "font/ttf";
    case ".woff": return "font/woff";
    case ".woff2": return "font/woff2";
    default: return "application/octet-stream";
  }
}

function getClientDistPath() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, "client", "dist") : null,
    process.resourcesPath ? path.join(process.resourcesPath, "app.asar", "client", "dist") : null,
    path.join(app.getAppPath(), "client", "dist"),
    path.join(__dirname, "..", "client", "dist"),
    path.join(__dirname, "client", "dist")
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch (_) {}
  }
  return path.join(app.getAppPath(), "client", "dist");
}

function getIndexPath() {
  const distDir = getClientDistPath();
  return path.join(distDir, "index.html");
}

function focusOrOpenWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  } else {
    createWindow();
  }
}

/**
 * Applies the Server Mode (Master PC with Tray & Local Server vs Client PC without Tray)
 */
function applyServerMode(serverIp) {
  currentServerIp = serverIp || "";
  const isMaster = isMasterMode(currentServerIp);
  const appIcon = getAppIcon();

  if (isMaster) {
    console.log("[Electron] Configuring as Master PC: Starting local backend & creating system tray...");
    
    // Electron owns the backend in development and packaged builds so it can restart it.
    startBackendServer(isDev);

    // Configure Windows auto-start on boot / restart for Master PC server
    if (!isDev && app.isPackaged) {
      try {
        app.setLoginItemSettings({
          openAtLogin: true,
          openAsHidden: true,
          path: process.execPath,
          args: ["--hidden"]
        });
        console.log("[Electron] Configured Windows Auto-Start on Boot (Master Server Mode).");
      } catch (e) {
        console.warn("[Electron] Failed to set auto-start settings:", e);
      }
    }

    // Create or update the persistent system tray icon for Master PC
    createOrUpdateTray({
      iconPath: appIcon,
      onOpenApp: focusOrOpenWindow,
      onRestartServer: () => restartBackendServer(isDev).catch(error => dialog.showErrorBox('Backend restart failed', error.message)),
      onOpenSettings: () => {
        focusOrOpenWindow();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("server:open-settings");
        }
      },
      onQuitApp: () => {
        console.log("[Electron] Explicit Quit from Master PC System Tray.");
        isQuitting = true;
        app.quit();
      },
      isDev
    });
  } else {
    console.log(`[Electron] Configuring as Client PC (Connecting to remote ${serverIp}): Stopping local backend & removing tray...`);
    
    // In Client PC mode, stop local backend server to save memory
    stopBackendServer().catch(error => console.error('[ServerManager]', error.message));

    // Remove Windows auto-start on Client PC
    if (!isDev && app.isPackaged) {
      try {
        app.setLoginItemSettings({
          openAtLogin: false
        });
        console.log("[Electron] Disabled Windows Auto-Start (Client Mode).");
      } catch (e) {
        console.warn("[Electron] Failed to clear auto-start settings:", e);
      }
    }

    // Destroy the system tray icon in Client mode
    destroyTray();
  }

  // Notify renderer window if available
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("server:status-change", {
      isMaster,
      serverIp: currentServerIp,
      isTrayActive: isTrayActive(),
      isServerRunning: isServerRunning(),
      lanIps: getLanIps()
    });
  }
}

function createWindow() {
  const appIcon = getAppIcon();
  const isHiddenLaunch = process.argv.includes("--hidden");

  mainWindow = new BrowserWindow({
    width: 1466,
    height: 960,
    minWidth: 1024,
    minHeight: 700,
    frame: false, // Frameless window to allow custom control panel
    transparent: false,
    hasShadow: true,
    autoHideMenuBar: true,
    title: "Daet Presbyterian Church — ChMS",
    ...(appIcon ? { icon: appIcon } : {}),
    show: false,
    backgroundColor: "#08111f",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: false,
      allowRunningInsecureContent: true
    }
  });

  mainWindow.setMenuBarVisibility(false);

  // Intercept window close: In Master PC mode, hide window to system tray instead of quitting!
  mainWindow.on("close", (event) => {
    const isMaster = isMasterMode(currentServerIp);
    if (!isQuitting && isMaster && !isDev) {
      event.preventDefault();
      mainWindow.hide();
      const { displayTrayNotification } = require("./trayManager");
      displayTrayNotification(
        "DPC Master Server Running",
        "The database server remains running in the background for all church client PCs. Click the system tray icon to re-open."
      );
      return false;
    }
  });

  if (!isHiddenLaunch) {
    // Show window smoothly when ready
    mainWindow.once("ready-to-show", () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
      }
    });

    // Also ensure window shows on dom-ready
    mainWindow.webContents.once("dom-ready", () => {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
        mainWindow.show();
        mainWindow.focus();
      }
    });

    // Safety fallback: Ensure window is visible even if ready-to-show event is missed/delayed
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
        console.log("[Electron] Displaying window via fallback timer.");
        mainWindow.show();
        mainWindow.focus();
      }
    }, 1000);
  } else {
    console.log("[Electron] Launched with --hidden flag (Windows Startup). Running silently in System Tray.");
  }

  // Handle load failure gracefully
  mainWindow.webContents.on("did-fail-load", (event, errorCode, errorDescription, validatedURL) => {
    console.error(`[Electron] Page failed to load (${errorCode}): ${errorDescription} at ${validatedURL}`);
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
  });

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    const message=`${new Date().toISOString()} Renderer terminated: ${details.reason}; exitCode=${details.exitCode}\n`;
    console.error('[Electron]',message.trim());
    fs.appendFile(path.join(app.getPath('userData'),'renderer-crashes.log'),message,()=>{});
    if(!isQuitting&&details.reason!=='clean-exit'&&mainWindow&&!mainWindow.isDestroyed()) {
      dialog.showMessageBox(mainWindow,{type:'error',title:'Application display stopped',message:'The application display stopped unexpectedly.',detail:'Reload to return to the app. Any unfinished backup may need to be retried.',buttons:['Reload app','Close'],defaultId:0}).then(result=>{if(result.response===0&&mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.reload();else if(result.response===1&&mainWindow&&!mainWindow.isDestroyed())mainWindow.close();}).catch(()=>{});
    }
  });

  // Handle maximize / unmaximize events to notify renderer
  mainWindow.on("maximize", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("window:maximize-change", true);
    }
  });
  mainWindow.on("unmaximize", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("window:maximize-change", false);
    }
  });

  // Handle keyboard shortcuts (Ctrl+R, F5, Ctrl+Shift+R, Ctrl+Shift+I, F12, Zoom)
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;

    const isMac = process.platform === "darwin";
    const controlKey = isMac ? input.meta : input.control;

    if ((databaseSetup?.busy || databaseRestarting) && ((controlKey && input.key.toLowerCase() === 'r') || input.key === 'F5')) {
      event.preventDefault();
      return;
    }

    // Reload: Ctrl+R or F5
    if ((controlKey && input.key.toLowerCase() === "r" && !input.shift) || input.key === "F5") {
      event.preventDefault();
      mainWindow.webContents.reload();
      return;
    }

    // Force Reload: Ctrl+Shift+R or Ctrl+F5
    if ((controlKey && input.key.toLowerCase() === "r" && input.shift) || (controlKey && input.key === "F5")) {
      event.preventDefault();
      mainWindow.webContents.reloadIgnoringCache();
      return;
    }

    // Toggle DevTools: Ctrl+Shift+I or F12
    if ((controlKey && input.key.toLowerCase() === "i" && input.shift) || input.key === "F12") {
      event.preventDefault();
      mainWindow.webContents.toggleDevTools();
      return;
    }
  });

  // Handle external links safely in system default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http:") || url.startsWith("https:")) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  // Forward renderer console logs to Electron process stdout for clean debugging
  mainWindow.webContents.on("console-message", (event, level, message, line, sourceId) => {
    const levelName = level === 3 ? "ERROR" : level === 2 ? "WARN" : "LOG";
    console.log(`[Renderer ${levelName}] ${message} (${sourceId}:${line})`);
  });

  if (isDev) {
    const devUrl = process.env.ELECTRON_START_URL || "http://localhost:3000";
    console.log("[Electron] Connecting to dev server URL:", devUrl);
    const tryLoadDevUrl = (retries = 15) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.loadURL(devUrl).catch((err) => {
        console.warn(`[Electron] Dev server at ${devUrl} not ready yet (${err.message}). Retrying in 1s... (${retries} left)`);
        if (retries > 0) {
          setTimeout(() => tryLoadDevUrl(retries - 1), 1000);
        }
      });
    };
    tryLoadDevUrl();
  } else {
    console.log("[Electron] Loading app via app://localhost/index.html...");
    mainWindow.loadURL("app://localhost/index.html").catch((err) => {
      console.error("[Electron] Failed to load app:// URL, fallback to file URL:", err);
      const distPath = getIndexPath();
      try {
        mainWindow.loadURL(pathToFileURL(distPath).href).catch((e) => {
          mainWindow.loadFile(distPath).catch((e2) => console.error("loadFile failed:", e2));
        });
      } catch (_) {
        mainWindow.loadFile(distPath).catch((e2) => console.error("loadFile failed:", e2));
      }
    });
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// Focus existing window if a second instance is launched
app.on("second-instance", () => {
  focusOrOpenWindow();
});

// Global unhandled error logging
process.on("uncaughtException", (err) => {
  console.error("[Electron] Uncaught Exception:", err);
});

// IPC Handlers for desktop control panel
ipcMain.handle("app:get-version", () => app.getVersion());
ipcMain.handle("app:get-platform", () => process.platform);

ipcMain.handle("window:minimize", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.minimize();
  }
});

ipcMain.handle("window:maximize", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.handle("window:is-maximized", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow.isMaximized();
  }
  return false;
});

ipcMain.handle("window:close", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    const isMaster = isMasterMode(currentServerIp);
    if (!isQuitting && isMaster && !isDev) {
      mainWindow.hide();
      const { displayTrayNotification } = require("./trayManager");
      displayTrayNotification(
        "DPC Master Server Running",
        "The database server remains running in the background for all church client PCs. Click the system tray icon to re-open."
      );
    } else {
      isQuitting = true;
      mainWindow.close();
    }
  }
});

ipcMain.handle("window:reload", () => {
  if (databaseSetup?.busy || databaseRestarting) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.reload();
  }
});

ipcMain.handle("window:force-reload", () => {
  if (databaseSetup?.busy || databaseRestarting) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.reloadIgnoringCache();
  }
});

ipcMain.handle("window:toggle-devtools", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.toggleDevTools();
  }
});

ipcMain.handle("dialog:show-message", async (event, options) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  return await dialog.showMessageBox(mainWindow, options);
});

// The desktop backup never enters renderer memory. A cancelled save performs no export.
ipcMain.handle("backup:save", async (event, input) => {
  if(!mainWindow||mainWindow.isDestroyed()||event.sender!==mainWindow.webContents||event.senderFrame!==mainWindow.webContents.mainFrame)throw new Error('Backup is only available from the main application window.');
  if(backupInProgress)throw new Error('A backup is already being saved.');
  if(databaseSetup?.busy)throw new Error('Wait for database setup to finish.');
  if(!input||typeof input.token!=='string'||input.token.length>16384||typeof input.password!=='string'||!input.password.trim()||input.password.length>1024)throw new Error('Account authorization is required.');
  const year=input.year;
  if(year!=='all'&&(!Number.isInteger(year)||year<1900||year>2100))throw new Error('Invalid backup year.');
  backupInProgress=true;
  const controller=new AbortController();
  const disconnected=()=>controller.abort();
  event.sender.once('destroyed',disconnected);
  event.sender.once('render-process-gone',disconnected);
  const deadline=setTimeout(()=>controller.abort(),20*60*1000);
  try {
    const selected=await dialog.showSaveDialog(mainWindow,{title:'Save database backup',defaultPath:`dpc_backup_${year==='all'?'full':year}_${Date.now()}.json`,filters:[{name:'JSON backup',extensions:['json']} ]});
    if(selected.canceled||!selected.filePath)return {cancelled:true};
    const result=await downloadBackup({url:backupServerUrl(loadServerConfig().serverIp),token:input.token,password:input.password,year,filePath:selected.filePath,signal:controller.signal});
    return {cancelled:false,bytes:result.bytes};
  } catch(error) {
    return {cancelled:false,error:controller.signal.aborted?'Backup save was interrupted. Please retry.':error.message||'Backup could not be saved.'};
  } finally {clearTimeout(deadline);event.sender.removeListener('destroyed',disconnected);event.sender.removeListener('render-process-gone',disconnected);backupInProgress=false;}
});

// Server & Tray Mode IPC Handlers
ipcMain.handle('database:status', async event => {
  requireMainWindow(event);
  const status = {available:process.platform === 'win32', isMaster:isMasterMode(loadServerConfig().serverIp), development:isDev, pendingRestart:getDatabaseSetup().imported, pendingMode:getDatabaseSetup().completedMode, pendingDatabase:getDatabaseSetup().completedDatabase};
  if (!status.available || !status.isMaster || status.pendingRestart) return status;
  try {
    const {connectionString, ssl} = getDatabaseConnectionOptions();
    const target = new URL(connectionString);
    const host = target.hostname === '[::1]' ? '::1' : target.hostname;
    const defaults = ['localhost','127.0.0.1','::1'].includes(host)
      ? {host, port:Number(target.port || 5432), database:decodeURIComponent(target.pathname.slice(1)), username:decodeURIComponent(target.username)}
      : undefined;
    return {...status, defaults, connection:await checkDatabase(connectionString, {ssl})};
  } catch {
    return {...status, connection:{state:'unavailable', error:'Saved database settings could not be read. Use Ctrl+D to check the connection.'}};
  }
});
ipcMain.handle('database:check-connection', async (event, input) => {
  requireMainWindow(event);
  if (process.platform !== 'win32' || !isMasterMode(loadServerConfig().serverIp)) return {state:'unavailable',error:'Check PostgreSQL on the Windows Master PC.'};
  try {
    const connection = validateConnection(input, {requireTrustedBackup:false});
    return await checkDatabase(connectionUrl(connection), {credentialsOnly:true});
  } catch (error) { return {state:'unavailable',error:error.message}; }
});
ipcMain.handle('database:choose-backup', async event => {
  requireMainWindow(event);
  try { return await getDatabaseSetup().choose(); }
  catch (error) { return {error:error.message}; }
});
ipcMain.handle('database:import', async (event, input) => {
  requireMainWindow(event);
  if (process.platform !== 'win32') return {error:'Database setup is supported on Windows.'};
  if (backupInProgress) return {error:'Wait for the backup download to finish.'};
  try { return await getDatabaseSetup().import(input); }
  catch (error) { return {error:error.message}; }
});
ipcMain.handle('database:create-empty', async (event, input) => {
  requireMainWindow(event);
  if (process.platform !== 'win32') return {error:'Database setup is supported on Windows.'};
  if (backupInProgress) return {error:'Wait for the backup download to finish.'};
  try { return await getDatabaseSetup().createEmpty(input); }
  catch (error) { return {error:error.message}; }
});
ipcMain.handle('database:restart', async event => {
  requireMainWindow(event);
  if (!databaseSetup?.imported || databaseSetup.busy || !isMasterMode(loadServerConfig().serverIp)) return {success:false,error:'Save the database connection on the Master PC first.'};
  try {
    databaseRestarting = true;
    await restartBackendServer(isDev);
    databaseSetup = undefined;
    return {success:true};
  } catch (error) { return {success:false,error:error.message}; }
  finally { databaseRestarting = false; }
});

ipcMain.handle("server:get-config", () => {
  const config = loadServerConfig();
  const isMaster = isMasterMode(config.serverIp);
  const hostname = require("os").hostname();
  return {
    serverIp: config.serverIp || "",
    isMaster,
    mode: isMaster ? "master" : "client",
    isTrayActive: isTrayActive(),
    isServerRunning: isServerRunning(),
    lanIps: getLanIps(),
    hostname,
    deviceUrl: `${hostname}:4000`,
    mDnsUrl: `${hostname}.local:4000`
  };
});

ipcMain.handle("server:set-config", async (event, newConfig) => {
  if (databaseSetup?.busy || databaseSetup?.imported) throw new Error('Finish database setup and restart the app before changing server mode.');
  const serverIp = (newConfig?.serverIp || "").trim();
  saveServerConfig({ serverIp });
  applyServerMode(serverIp);
  const isMaster = isMasterMode(serverIp);
  const hostname = require("os").hostname();
  return {
    success: true,
    serverIp,
    isMaster,
    mode: isMaster ? "master" : "client",
    isTrayActive: isTrayActive(),
    isServerRunning: isServerRunning(),
    lanIps: getLanIps(),
    hostname,
    deviceUrl: `${hostname}:4000`,
    mDnsUrl: `${hostname}.local:4000`
  };
});

ipcMain.handle("server:get-local-ips", () => {
  const hostname = require("os").hostname();
  return {
    lanIps: getLanIps(),
    hostname,
    deviceUrl: `${hostname}:4000`,
    mDnsUrl: `${hostname}.local:4000`
  };
});

ipcMain.handle("server:restart", async event => {
  requireMainWindow(event);
  if (!isMasterMode(loadServerConfig().serverIp) || databaseSetup?.busy || databaseSetup?.imported) return {success:false,error:'Finish database setup on the Master PC first.'};
  try { await restartBackendServer(isDev); return {success:true}; }
  catch (error) { return {success:false,error:error.message}; }
});

// App Lifecycle
app.whenReady().then(() => {
  // Register custom 'app://' protocol to serve production assets smoothly without file:// CORS or module issues
  protocol.handle("app", (request) => {
    try {
      const parsedUrl = new URL(request.url);
      let pathname = decodeURIComponent(parsedUrl.pathname);
      if (!pathname || pathname === "/" || pathname === "\\") {
        pathname = "/index.html";
      }
      const relativePath = pathname.replace(/^\/+/, "");
      const clientDist = getClientDistPath();
      let filePath = path.join(clientDist, relativePath);

      // If requested path does not exist and is NOT a static asset, fallback to index.html for SPA
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        const isAsset = /\.(js|mjs|css|json|png|jpg|jpeg|webp|svg|ico|ttf|woff|woff2|map)$/i.test(pathname);
        if (!isAsset) {
          filePath = path.join(clientDist, "index.html");
        }
      }

      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const fileData = fs.readFileSync(filePath);
        const mime = getMimeType(filePath);
        return new Response(fileData, {
          status: 200,
          headers: {
            "Content-Type": mime,
            "Cache-Control": "no-cache"
          }
        });
      }
      console.warn(`[Electron app://] 404 Not Found: ${filePath} (requested: ${request.url})`);
    } catch (e) {
      console.error("[Electron Protocol Error]", e);
    }
    return new Response("Not Found", { status: 404 });
  });

  createWindow();

  // Load initial server configuration and apply mode (Master PC + Tray vs Client PC)
  const config = loadServerConfig();
  applyServerMode(config.serverIp);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  const isMaster = isMasterMode(currentServerIp);
  // If in Master PC mode and not quitting, keep running in tray and server active
  if (!isMaster || isQuitting) {
    app.quit();
  }
});

let backendShutdownStarted = false;
let backendShutdownFinished = false;
app.on("before-quit", event => {
  if (databaseSetup?.busy || databaseRestarting) {
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      dialog.showMessageBox(mainWindow,{type:'info',message:'Database setup is still running.',detail:'Wait for it to finish before closing the app.'});
    }
    return;
  }
  isQuitting = true;
  if (!backendShutdownFinished) {
    event.preventDefault();
    if (!backendShutdownStarted) {
      backendShutdownStarted = true;
      stopBackendServer().catch(error => console.error('[ServerManager]', error.message)).finally(() => {
        backendShutdownFinished = true;
        destroyTray();
        app.quit();
      });
    }
  }
});

app.on("will-quit", () => {
  isQuitting = true;
  destroyTray();
});
