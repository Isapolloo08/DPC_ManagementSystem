import {test,expect} from '@playwright/test';

for(const role of ['Admin','Pastor'])for(const update of [true,false])test(`${role} records a session from Groups with current-progress update ${update}`,async({page},info)=>{
  page.on('pageerror',error=>{throw error;});
  await page.clock.setFixedTime(new Date('2026-10-15T04:00:00Z'));
  const group={id:11,name:'Discipleship group',status:'active',curriculum:'Discipleship Training 2',curriculum_total_chapters:8,current_chapter:'Chapter 5',progress_stage:'intro',progress_notes:'Previous notice',meeting_day:'Wednesday',meeting_time:'7:00 PM',category:'General',leader_name:'Test Leader',members:[],member_count:1};
  const sessions:any[]=[];const writes:any[]=[];
  let failSave=role==='Admin'&&update;
  await page.addInitScript(role=>{
    sessionStorage.setItem('dpc_intro_shown','true');localStorage.setItem(`dpc_help_welcome_v1:1:${role}`,'seen');
    localStorage.setItem('dpc_theme_mode',role==='Admin'?'dark':'light');
    localStorage.setItem('chms_token','e30.'+btoa(JSON.stringify({exp:4102444800}))+'.test');
  },role);
  await page.route('**/api/**',async route=>{
    const url=new URL(route.request().url());const path=url.pathname;let json:any=[];
    if(path.endsWith('/auth/setup-status'))json={hasUsers:true,hasAdmin:true};
    else if(path.endsWith('/auth/me'))json={user:{id:1,name:`Test ${role}`,email:'facilitator@example.test',username:'facilitator',role_name:role,ministries:[]}};
    else if(path.endsWith('/groups/11/attendance')) {
      if(route.request().method()==='POST') {
        if(failSave)return route.fulfill({status:500,json:{error:'Attendance save failed; please retry.'}});
        const body=route.request().postDataJSON();writes.push(body);
        sessions.push({id:1,session_date:body.session_date,topic_title:body.topic_title,chapter:body.chapter,progress_stage:body.progress_stage,notes:body.notes,recorded_by_name:`Test ${role}`,attendees:[],absentees:[],excused:[],present_count:1,absent_count:0,excused_count:0,total_enrolled:1});
        if(body.update_group_progress)Object.assign(group,{curriculum:body.topic_title,current_chapter:body.chapter,progress_stage:body.progress_stage,progress_notes:body.notes});
        json={message:'Saved'};
      } else json={group,sessions,members:[{member_id:9,display_name:'Test Disciple'}],summary:{}};
    }
    else if(path.endsWith('/groups')||path.endsWith('/groups/mine'))json=[group];
    else if(path.endsWith('/study-topics'))json={topics:[{id:1,title:group.curriculum,total_chapters:8}],total_count:1};
    else if(path.endsWith('/reports/dashboard'))json={metrics:{},ministry_breakdown:[]};
    else if(path.endsWith('/settings/general'))json={settings:{},list:[]};
    else if(path.endsWith('/notifications'))json={items:[],unread_count:0};
    else if(path.endsWith('/members/birthdays'))json={celebrants:[],counts:{}};
    else if(path.endsWith('/members/baptism-candidates/qualified'))json={candidates:[],counts:{}};
    else if(path.endsWith('/dishwashing/schedule'))json={schedule:[]};
    await route.fulfill({json});
  });
  await page.goto('/');
  await page.locator('aside').getByTitle('Bible Study Groups',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Update Chapter',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Record Attendance',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Weekly Roll-Call Attendance',exact:true});
  await expect(dialog.getByLabel('Book / Study Topic')).toHaveValue(group.curriculum);
  const checkbox=dialog.getByRole('checkbox',{name:/Update the group's current (book|chapter)/});
  await expect(checkbox).toBeChecked();await checkbox.setChecked(update);
  await dialog.getByLabel('Chapter / Lesson').selectOption('Chapter 6');
  await dialog.getByLabel('Study progress stage').selectOption('review');
  await dialog.getByLabel('Lesson Notice & Specific Location (Saan Banda Sila)').fill('Chapter 6, page 18');
  await expect(dialog.getByText('Test Disciple',{exact:true})).toBeVisible();
  if(update){
    await dialog.getByRole('button',{name:'Change session meeting date',exact:true}).click();
    const flyout=dialog.locator('#session-flyout-panel');
    await expect(flyout).toBeVisible();
    await expect.poll(()=>dialog.evaluate(element=>element.getBoundingClientRect().width)).toBeGreaterThan(800);
    const formBox=await dialog.locator('form').boundingBox();
    const flyoutBox=await flyout.boundingBox();
    expect(flyoutBox!.x).toBeGreaterThanOrEqual(formBox!.x+formBox!.width-2);
    await expect(dialog.getByLabel('Book / Study Topic')).toBeVisible();
    await page.screenshot({path:info.outputPath(`attached-session-picker-${role}.png`)});
    await dialog.getByRole('button',{name:'Close session flyout',exact:true}).click();
  }
  if(update)await page.screenshot({path:info.outputPath(`group-attendance-${role}.png`)});
  if(role==='Admin'&&update){
    await page.setViewportSize({width:390,height:844});
    await expect(dialog.getByRole('button',{name:'Log Verified Attendance',exact:true})).toBeInViewport();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath('group-attendance-mobile.png')});
  }
  await dialog.getByRole('button',{name:'Log Verified Attendance',exact:true}).click();
  if(failSave){
    await expect(dialog.getByRole('alert')).toContainText('Attendance save failed');
    await expect(dialog.getByLabel('Chapter / Lesson')).toHaveValue('Chapter 6');
    await expect(checkbox).toBeChecked();
    failSave=false;
    await dialog.getByRole('button',{name:'Log Verified Attendance',exact:true}).click();
  }
  await expect(dialog).not.toBeVisible();
  expect(writes).toHaveLength(1);expect(writes[0]).toMatchObject({session_date:'2026-10-14',chapter:'Chapter 6',progress_stage:'review',notes:'Chapter 6, page 18',update_group_progress:update,records:[{member_id:9,status:'present',notes:''}]});
  expect(group.current_chapter).toBe(update?'Chapter 6':'Chapter 5');
  await page.getByRole('button',{name:'Session History',exact:true}).click();
  const history=page.getByRole('dialog',{name:'Session History',exact:true});
  await expect(history.getByText('Chapter 6, page 18',{exact:true})).toBeVisible();
  await expect(history.getByText(`Recorded by: Test ${role}`,{exact:false})).toBeVisible();
});
