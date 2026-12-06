export interface DatabaseConnectionCheck {
  state:'exists'|'missing'|'authentication_failed'|'unavailable';
  error?:string;
}

export interface DatabaseSetupStatus {
  available:boolean;
  isMaster:boolean;
  development:boolean;
  pendingRestart:boolean;
  pendingMode?:'empty'|'import';
  pendingDatabase?:string;
  connection?:DatabaseConnectionCheck;
  defaults?:{host:string;port:number;database:string;username:string};
}

export interface ElectronAPI {
  getDatabaseSetupStatus?: () => Promise<DatabaseSetupStatus>;
  checkDatabaseConnection?: (input:{host:string;port:number;database:string;username:string;password:string}) => Promise<DatabaseConnectionCheck>;
  chooseDatabaseBackup?: () => Promise<{cancelled?:boolean;name?:string;bytes?:number;error?:string}>;
  importDatabase?: (input:{host:string;port:number;database:string;username:string;password:string;trusted:boolean}) => Promise<{success?:boolean;database?:string;error?:string;warning?:string}>;
  createEmptyDatabase?: (input:{host:string;port:number;database:string;username:string;password:string}) => Promise<{success?:boolean;database?:string;error?:string;warning?:string}>;
  restartAfterDatabaseImport?: () => Promise<{success:boolean;error?:string}>;
  onDatabaseImportProgress?: (callback:(stage:string)=>void) => () => void;
  isElectron: boolean;
  saveBackup?: (input: {year:number|"all";password:string;token:string}) => Promise<{cancelled:boolean;bytes?:number;error?:string}>;
  getVersion: () => Promise<string>;
  getPlatform: () => Promise<string>;
  minimize: () => Promise<void>;
  maximize: () => Promise<void>;
  isMaximized: () => Promise<boolean>;
  close: () => Promise<void>;
  onMaximizeChange: (callback: (isMax: boolean) => void) => () => void;
  showMessage: (options: any) => Promise<any>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
