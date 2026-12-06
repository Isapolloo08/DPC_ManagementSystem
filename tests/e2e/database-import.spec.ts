import {test,expect,type Page} from '@playwright/test';

async function prepare(page:Page,options:{theme?:string;client?:boolean;browser?:boolean;failure?:boolean;development?:boolean;fresh?:boolean;startupState?:'exists'|'missing'|'authentication_failed'|'unavailable';checkState?:'exists'|'missing'|'authentication_failed'}={}) {
  const errors:string[]=[];
  const writes:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.addInitScript(options=>{
    sessionStorage.setItem('dpc_intro_shown','true');
    localStorage.removeItem('chms_token');
    localStorage.setItem('dpc_theme_mode',options.theme || 'light');
    if(options.browser)return;
    let progress:((stage:string)=>void)|undefined;
    (window as any).setupCalls=[];
    (window as any).electronAPI={
      isElectron:true,
      getDatabaseSetupStatus:async()=>({available:true,isMaster:!options.client,development:Boolean(options.development),pendingRestart:false,connection:options.startupState?{state:options.startupState,error:['authentication_failed','unavailable'].includes(options.startupState)?'PostgreSQL connection needs attention':undefined}:undefined}),
      checkDatabaseConnection:async()=>({state:options.checkState || 'missing',error:options.checkState==='authentication_failed'?'PostgreSQL rejected the username or password.':undefined}),
      chooseDatabaseBackup:async()=>({cancelled:false,name:'church master backup.backup',bytes:4*1024*1024}),
      onDatabaseImportProgress:(callback:(stage:string)=>void)=>{progress=callback;return()=>{progress=undefined;};},
      importDatabase:(input:unknown)=>new Promise(resolve=>{
        (window as any).setupCalls.push(input); progress?.('restoring');
        (window as any).finishDatabaseImport=()=>resolve(options.failure?{error:'That database already exists. Choose a new name.'}:{success:true,database:'chms_db'});
      }),
      createEmptyDatabase:(input:unknown)=>new Promise(resolve=>{
        (window as any).setupCalls.push(input); progress?.('initializing');
        (window as any).finishDatabaseImport=()=>resolve(options.failure?{error:'That database already exists. Choose a new name.'}:{success:true,database:'chms_db'});
      }),
      restartAfterDatabaseImport:async()=>{sessionStorage.setItem('backendRestartRequested','true');return {success:true};},
    };
  },options);
  await page.route('**/api/**',async route=>{
    if(route.request().method()!=='GET'){writes.push(route.request().url());await route.abort();return;}
    await route.fulfill({json:route.request().url().includes('setup-status')?{hasUsers:true,hasAdmin:true}:[]});
  });
  await page.goto('/');
  // Wait for the shortcut listener, including when the API has no authenticated user.
  await expect(page.getByRole('button',{name:/Sign In/i}).first()).toBeVisible();
  if (options.startupState) {
    await expect.poll(() => page.getByRole('dialog',{name:'Database setup',exact:true}).count()).toBe(options.startupState==='missing' && !options.client ? 1 : 0);
    if (['authentication_failed','unavailable'].includes(options.startupState) && !options.client) await expect(page.getByRole('alert')).toContainText('PostgreSQL connection needs attention');
  }
  await page.keyboard.press('Control+d');
  const dialog=page.getByRole('dialog',{name:'Database setup',exact:true});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Checking this PC…')).toHaveCount(0);
  if(!options.fresh && !options.browser && !options.client)await dialog.getByRole('radio',{name:'Import backup',exact:true}).check();
  return {dialog,errors,writes};
}

for(const theme of ['light','dark'])test(`Ctrl+D opens a responsive import dialog before login (${theme})`,async({page},testInfo)=>{
  const {dialog,errors,writes}=await prepare(page,{theme});
  await expect(dialog.getByRole('button',{name:'Create & import'})).toBeDisabled();
  await dialog.getByRole('button',{name:'Choose backup file',exact:true}).click();
  await expect(dialog.getByText('church master backup.backup',{exact:true})).toBeVisible();
  await page.keyboard.press('Control+d');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.screenshot({path:testInfo.outputPath(`database-import-${theme}-desktop.png`)});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:testInfo.outputPath(`database-import-${theme}-mobile.png`)});
  expect(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true);
  await dialog.getByLabel('PostgreSQL password').fill('fixture-password');
  await dialog.getByRole('checkbox').check();
  await expect(dialog.getByRole('button',{name:'Create & import'})).toBeEnabled();
  await dialog.getByRole('button',{name:'Create & import'}).click();
  await expect(dialog.getByRole('status')).toContainText('Importing records');
  await expect(dialog.getByRole('button',{name:'Close database setup'})).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+p');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  expect(await page.evaluate(()=>(window as any).setupCalls.length)).toBe(1);
  await page.evaluate(()=>(window as any).finishDatabaseImport());
  await expect(dialog.getByRole('heading',{name:'Database imported'})).toBeVisible();
  await expect(dialog.getByLabel('PostgreSQL password')).toHaveCount(0);
  await dialog.getByRole('button',{name:'Restart app',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('backendRestartRequested'))).toBe('true');
  expect(errors).toEqual([]); expect(writes).toEqual([]);
});

for (const startupState of ['exists','missing','authentication_failed','unavailable'] as const) test(`automatic setup opens only for missing database: ${startupState}`,async({page})=>{
  await prepare(page,{startupState,fresh:true});
});

test('Client mode never opens local setup automatically',async({page})=>{
  await prepare(page,{startupState:'missing',client:true});
});

for (const checkState of ['exists','missing','authentication_failed'] as const) test(`connection check reports ${checkState} without creating a database`,async({page})=>{
  const {dialog}=await prepare(page,{fresh:true,checkState});
  await dialog.getByLabel('PostgreSQL password').fill('fixture-password');
  await dialog.getByRole('button',{name:'Check connection',exact:true}).click();
  await expect(dialog).toContainText(checkState==='authentication_failed'?'rejected the username or password':checkState==='exists'?'database already exists':'does not exist yet');
  expect(await page.evaluate(()=>(window as any).setupCalls.length)).toBe(0);
  if(checkState!=='missing') {
    await dialog.getByRole('button',{name:'Create empty database',exact:true}).click();
    await expect(dialog.getByRole('alert')).toContainText(checkState==='exists'?'already exists':'rejected');
    expect(await page.evaluate(()=>(window as any).setupCalls.length)).toBe(0);
  }
});

test('restart in development waits for backend success before reloading the UI',async({page})=>{
  const {dialog}=await prepare(page,{fresh:true,development:true});
  await dialog.getByLabel('New database name',{exact:true}).fill('custom_dpc');
  await dialog.getByLabel('PostgreSQL password').fill('fixture-password');
  await dialog.getByRole('button',{name:'Create empty database',exact:true}).click();
  await page.evaluate(()=>(window as any).finishDatabaseImport());
  await expect(dialog.getByRole('heading',{name:'Empty database created',exact:true})).toBeVisible();
  await page.evaluate(()=>{
    window.electronAPI!.restartAfterDatabaseImport=()=>new Promise(resolve=>{
      (window as any).finishBackendRestart=resolve;
    });
  });
  await dialog.getByRole('button',{name:'Restart app',exact:true}).click();
  await expect(dialog.getByRole('status')).toContainText('Restarting backend');
  await expect(dialog.getByRole('button',{name:'Restart app',exact:true})).toBeDisabled();
  await expect(dialog).toBeVisible();
  await Promise.all([page.waitForEvent('load'),page.evaluate(()=>(window as any).finishBackendRestart({success:true}))]);
  await expect(dialog).not.toBeVisible();
});

test('backend restart failure keeps the setup result visible and lets the user retry',async({page})=>{
  const {dialog}=await prepare(page,{fresh:true});
  await dialog.getByLabel('PostgreSQL password').fill('fixture-password');
  await dialog.getByRole('button',{name:'Create empty database',exact:true}).click();
  await page.evaluate(()=>(window as any).finishDatabaseImport());
  await expect(dialog.getByRole('heading',{name:'Empty database created',exact:true})).toBeVisible();
  await page.evaluate(()=>{
    window.electronAPI!.restartAfterDatabaseImport=async()=>({success:false,error:'Backend startup failed for the selected database.'});
  });
  await dialog.getByRole('button',{name:'Restart app',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText('Backend startup failed');
  await expect(dialog.getByRole('heading',{name:'Empty database created',exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Restart app',exact:true})).toBeEnabled();
});

for(const theme of ['light','dark'])test(`one-button fresh setup needs no backup and guides initial Admin creation (${theme})`,async({page},testInfo)=>{
  const {dialog,errors,writes}=await prepare(page,{fresh:true,theme});
  await expect(dialog.getByRole('radio')).toHaveCount(2);
  await expect(dialog.getByRole('radio',{name:'Use existing database',exact:true})).toHaveCount(0);
  await expect(dialog.getByRole('radio',{name:'Start fresh'})).toBeChecked();
  await expect(dialog.getByRole('button',{name:'Choose backup file'})).toHaveCount(0);
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'Create empty database',exact:true})).toBeDisabled();
  await page.screenshot({path:testInfo.outputPath(`fresh-setup-${theme}-form.png`)});
  await dialog.getByLabel('PostgreSQL password').fill('fixture-password');
  await dialog.getByRole('button',{name:'Create empty database',exact:true}).click();
  await expect(dialog.getByRole('status')).toContainText('Creating system tables');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(()=>(window as any).setupCalls.length)).toBe(1);
  await page.evaluate(()=>(window as any).finishDatabaseImport());
  await expect(dialog.getByRole('heading',{name:'Empty database created'})).toBeVisible();
  await expect(dialog).toContainText('create your first Admin account');
  await page.screenshot({path:testInfo.outputPath(`fresh-setup-${theme}.png`)});
  expect(errors).toEqual([]);expect(writes).toEqual([]);
});

test('existing database errors preserve the form and allow correcting the new database name',async({page})=>{
  const {dialog,errors}=await prepare(page,{failure:true});
  await dialog.getByRole('button',{name:'Choose backup file',exact:true}).click();
  await dialog.getByLabel('PostgreSQL password').fill('fixture-password');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button',{name:'Create & import'}).click();
  await page.evaluate(()=>(window as any).finishDatabaseImport());
  await expect(dialog.getByRole('alert')).toContainText('already exists');
  await dialog.getByLabel('New database name').fill('chms_new_pc');
  await expect(dialog.getByRole('button',{name:'Create & import'})).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await page.keyboard.press('Control+d');
  await expect(dialog.getByLabel('PostgreSQL password')).toHaveValue('');
  expect(errors).toEqual([]);
});

for(const mode of ['client','browser'] as const)test(`import explains availability in ${mode} mode`,async({page})=>{
  const {dialog,errors,writes}=await prepare(page,{[mode]:true});
  await expect(dialog).toContainText(mode==='client'?'This PC is in Client mode':'Open the Windows desktop app');
  await expect(dialog.getByRole('button',{name:'Create & import'})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  expect(errors).toEqual([]); expect(writes).toEqual([]);
});
