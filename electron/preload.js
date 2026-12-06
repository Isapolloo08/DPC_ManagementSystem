const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  isElectron: true,
  getDatabaseSetupStatus: () => ipcRenderer.invoke('database:status'),
  checkDatabaseConnection: input => ipcRenderer.invoke('database:check-connection', input),
  chooseDatabaseBackup: () => ipcRenderer.invoke('database:choose-backup'),
  importDatabase: input => ipcRenderer.invoke('database:import', input),
  createEmptyDatabase: input => ipcRenderer.invoke('database:create-empty', input),
  restartAfterDatabaseImport: () => ipcRenderer.invoke('database:restart'),
  onDatabaseImportProgress: callback => {
    const listener = (_event, stage) => callback(stage);
    ipcRenderer.on('database:import-progress', listener);
    return () => ipcRenderer.removeListener('database:import-progress', listener);
  },
  saveBackup: (input) => ipcRenderer.invoke("backup:save", input),
  getVersion: () => ipcRenderer.invoke("app:get-version"),
  getPlatform: () => ipcRenderer.invoke("app:get-platform"),
  minimize: () => ipcRenderer.invoke("window:minimize"),
  maximize: () => ipcRenderer.invoke("window:maximize"),
  isMaximized: () => ipcRenderer.invoke("window:is-maximized"),
  close: () => ipcRenderer.invoke("window:close"),
  reload: () => ipcRenderer.invoke("window:reload"),
  forceReload: () => ipcRenderer.invoke("window:force-reload"),
  toggleDevTools: () => ipcRenderer.invoke("window:toggle-devtools"),
  onMaximizeChange: (callback) => {
    const listener = (_event, isMax) => callback(isMax);
    ipcRenderer.on("window:maximize-change", listener);
    return () => ipcRenderer.removeListener("window:maximize-change", listener);
  },
  showMessage: (options) => ipcRenderer.invoke("dialog:show-message", options),
  // Master PC & Server Mode Management
  getServerConfig: () => ipcRenderer.invoke("server:get-config"),
  setServerConfig: (config) => ipcRenderer.invoke("server:set-config", config),
  getLocalIps: () => ipcRenderer.invoke("server:get-local-ips"),
  restartServer: () => ipcRenderer.invoke("server:restart"),
  onServerStatusChange: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("server:status-change", listener);
    return () => ipcRenderer.removeListener("server:status-change", listener);
  }
});
