// Actual local guide-demo recordings. All data and writes stay in browser memory.
const {chromium}=require('playwright');
const fs=require('fs'),path=require('path');
const ROOT=__dirname, raw=path.join(ROOT,'raw');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const browser=await chromium.launch();
 const context=await browser.newContext({viewport:{width:1280,height:1000},recordVideo:{dir:raw,size:{width:1280,height:1000}}});
 const page=await context.newPage(); const shots=[];const errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:3012/?guide-demo=1&role=Admin&theme=light&guide=page-dashboard');
 await page.locator('aside').waitFor();await pause(2200);
 await page.getByRole('button',{name:'Close guide',exact:true}).click();
 // Reuse the established sample fixtures for visits, invitations and event roster.
 const fixture=fs.readFileSync(path.join(ROOT,'../capture-fixtures.cjs'),'utf8');
 const body=fixture.split('await page.evaluate(async()=>{')[1].split('\n });')[0];
 await page.evaluate(new Function('return (async()=>{'+body+'})()'));
 await page.evaluate(async()=>{
  const {api}=await import('/src/api.ts');
  api.getNotifications=async()=>({items:[],notifications:[],total:0,unread:0,unreadCount:0,page:1,totalPages:1,limit:20});
  const cursor=document.createElement('div');cursor.id='demo-cursor';
  cursor.innerHTML='<svg width="35" height="44" viewBox="0 0 35 44"><path d="M3 2 L3 32 L12 25 L20 41 L27 37 L19 22 L31 22Z" fill="#147c78" stroke="white" stroke-width="2.5"/></svg>';
  cursor.style.cssText='position:fixed;left:500px;top:300px;z-index:2147483647;pointer-events:none;filter:drop-shadow(0 2px 3px #142d4266)';document.body.appendChild(cursor);
  window.addEventListener('mousemove',e=>{cursor.style.left=e.clientX+'px';cursor.style.top=e.clientY+'px'});
  window.addEventListener('mousedown',e=>{const ripple=document.createElement('div');ripple.style.cssText=`position:fixed;left:${e.clientX-18}px;top:${e.clientY-18}px;width:36px;height:36px;border:3px solid #14b8a6;border-radius:50%;z-index:2147483646;pointer-events:none`;document.body.appendChild(ripple);ripple.animate([{transform:'scale(.4)',opacity:1},{transform:'scale(2)',opacity:0}],{duration:550}).onfinish=()=>ripple.remove()});
 });
 const recordingStart=await page.evaluate(()=>performance.now());
 async function now(){return (await page.evaluate(()=>performance.now())-recordingStart)/1000}
 async function click(loc){await loc.first().scrollIntoViewIfNeeded();const b=await loc.first().boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:24});await pause(220);await loc.first().click();await pause(650)}
 const nav=label=>click(page.locator('aside').getByTitle(label,{exact:true}));
 async function shot(id,duration,action){const start=await now();try{await action();await pause(900);shots.push({id,start,end:await now(),duration});await page.screenshot({path:path.join(raw,id+'.png')});}catch(e){errors.push(id+': '+String(e));shots.push({id,start,end:await now(),duration,failed:true});}}
 await shot('members',8,async()=>{await pause(900);await nav('Members & Families');await click(page.locator('[data-guide="member-details"]'));});
 await click(page.locator('[data-modal-header] button').last());
 await nav('Attendance Live');
 await shot('attendance',7,async()=>{await click(page.locator('[data-guide="attendance-batch"]'));await click(page.locator('[data-guide="attendance-method-selected"]'));await click(page.getByRole('button',{name:/Select All \(/}));await click(page.locator('[data-guide="attendance-batch-save"]'));});
 await nav('Calendar');
 await shot('event',3,async()=>{await click(page.getByRole('button',{name:'Event Attendance & Check-In',exact:true}));});
 await shot('groups',4,async()=>{await nav('Bible Study Groups');});
 await shot('curriculum',3,async()=>{await nav('Curriculum Books/Topics');});
 await shot('reading',3,async()=>{await nav('Daily Bible Reading');});
 await shot('calendar',4,async()=>{await nav('Calendar');});
 await shot('invitations',3,async()=>{await click(page.getByRole('button',{name:'Event Attendance & Check-In',exact:true}));await click(page.getByRole('button',{name:'Invitations & responses',exact:true}));});
 await shot('visits',3,async()=>{await nav('Planned visits');await page.getByRole('region',{name:'Visitor plans',exact:true}).scrollIntoViewIfNeeded();});
 await shot('duty',3,async()=>{await nav('Saturday Duty Roster');});
 await shot('dishwashing',2.5,async()=>{await nav('Dishwashing Roster');});
 await shot('announcements',2.5,async()=>{await nav('Announcements');});
 await shot('notifications',1.5,async()=>{await nav('Notifications');});
 await shot('analytics',1.5,async()=>{await nav('Analytics & Trends');});
 await shot('users',1.5,async()=>{await nav('User Management');});
 await shot('backups',1.5,async()=>{await nav('Settings & Backups');await click(page.getByRole('button',{name:/Backup & Data Management/}));});
 const video=page.video();const recordingOffset=recordingStart/1000;
 await context.close();await video.saveAs(path.join(raw,'ui-interactions.webm'));await browser.close();
 fs.writeFileSync(path.join(ROOT,'capture.json'),JSON.stringify({recordingOffset,shots,errors},null,2));console.log(JSON.stringify({shots:shots.length,errors}));
})().catch(e=>{console.error(e);process.exit(1)});
