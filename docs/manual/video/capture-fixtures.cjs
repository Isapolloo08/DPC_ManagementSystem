// Local sample-data capture only. No production API or database is used.
const path=require('path');
const {chromium}=require(path.join(process.cwd(),'node_modules/playwright'));
const dest=path.join(__dirname,'assets');
async function ready(page,tab){
 await page.goto('http://127.0.0.1:3012/?guide-demo=1&role=Admin&theme=light&guide=page-'+tab);
 await page.waitForSelector('aside');await page.waitForTimeout(1800);
 const close=page.getByRole('button',{name:'Close guide',exact:true});if(await close.count())await close.click();
}
(async()=>{
 const browser=await chromium.launch();const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await page.emulateMedia({reducedMotion:'reduce'});
 await ready(page,'attendance');
 await page.locator('[data-guide="attendance-roster"]').scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(dest,'sunday-focus.png')});
 await page.locator('[data-guide="attendance-batch"]').click();
 await page.locator('[data-guide="attendance-methods"]').scrollIntoViewIfNeeded().catch(()=>{});
 await page.locator('[data-guide="attendance-batch-save"]').scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(dest,'batch-focus.png')});
 await ready(page,'dashboard');
 await page.evaluate(async()=>{
  const {api}=await import('/src/api.ts');
  api.getPlannedVisits=async()=>({items:[
   {id:9901,full_name:'Ana Sample',visit_date:'2026-10-18',party:'With family',status:'New',visitor_reply:'Confirmed',created_at:'2026-10-14T01:00:00Z'},
   {id:9902,full_name:'Ben Sample',visit_date:'2026-10-18',party:'Just me',status:'Contacted',visitor_reply:'Pending',created_at:'2026-10-14T01:00:00Z'}],total:2,page:1,totalPages:1});
  api.getVisitSyncState=async()=>({state:'No pending online visits',source_id:'sample-online-source',last_check:'2026-10-14T01:00:00Z',pending:[]});
  api.getEventAttendanceRoster=async(id)=>({event:{id,title:'Sample Church Fellowship',start_time:'2026-10-14T08:00:00+08:00',end_time:'2026-10-14T23:59:00+08:00',location:'Sample Fellowship Room'},attendance_window:{open:true},attendance_closed_at:null,can_finalize_attendance:true,can_manage_sunday_reflection:false,scope_ministries:[{id:4,name:'Youth',closed:false}],summary:{},guests:[],attendees:[
   {member_id:9101,first_name:'Ana',last_name:'Sample',ministry_id:4,ministry_name:'Youth',household_name:'Sample Santos Family',status:'attended',attendance_confirmed:true,invitation_answer:'yes'},
   {member_id:9102,first_name:'Ben',last_name:'Sample',ministry_id:4,ministry_name:'Youth',household_name:'Sample Santos Family',status:'registered',attendance_confirmed:false,invitation_answer:'yes'},
   {member_id:9103,first_name:'Carlo',last_name:'Sample',ministry_id:4,ministry_name:'Youth',status:'registered',attendance_confirmed:false,invitation_answer:'yes'}]});
  api.getEventInvitations=async()=>({links:[],counts:{yes:2,no:1,maybe:1,pending:1},limit:100,responses:[
   {id:9901,name:'Ana Sample',contact:'Church member',member_id:9101,answer:'yes',reason:'',updated_at:'2026-10-14T01:00:00Z'},
   {id:9902,name:'Ben Sample',contact:'Church member',member_id:9102,answer:'maybe',reason:'',updated_at:'2026-10-14T01:00:00Z'}]});
  api.getInvitationSyncState=async()=>({state:'No pending online submissions',source_id:null,pending:[],last_check:null});
 });
 await page.locator('aside').getByTitle('Planned visits',{exact:true}).click();
 await page.getByRole('region',{name:'Visitor plans',exact:true}).waitFor();
 await page.getByRole('region',{name:'Visitor plans',exact:true}).scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(dest,'visits-focus.png')});
 await page.locator('aside').getByTitle('Calendar',{exact:true}).click();await page.waitForTimeout(700);
 const attendance=page.getByRole('button',{name:'Event Attendance & Check-In',exact:true});
 await attendance.scrollIntoViewIfNeeded();await attendance.click();await page.waitForTimeout(700);
 await page.screenshot({path:path.join(dest,'event-focus.png')});
 await page.getByRole('button',{name:'Invitations & responses',exact:true}).click();await page.waitForTimeout(500);
 await page.getByRole('heading',{name:'Event responses',exact:true}).scrollIntoViewIfNeeded();
 await page.screenshot({path:path.join(dest,'invitations-focus.png')});
 await browser.close();console.log('Captured five sample UI feature screens.');
})().catch(e=>{console.error(e);process.exitCode=1;});
