import {test,expect,type Page} from '@playwright/test';

async function openReading(page:Page, anchor:'default'|'legacy'|'custom') {
  await page.clock.setFixedTime(new Date('2026-01-06T04:00:00Z'));
  await page.addInitScript(anchor=>{
    sessionStorage.setItem('dpc_intro_shown','true');
    localStorage.setItem('dpc_help_welcome_v1:1:Member','seen');
    localStorage.setItem('chms_token','e30.'+btoa(JSON.stringify({exp:4102444800}))+'.test');
    if(anchor!=='default') {
      localStorage.setItem('dpc_bible_anchor_book',anchor==='legacy'?'Ezekiel':'Matthew');
      localStorage.setItem('dpc_bible_anchor_chapter',anchor==='legacy'?'29':'1');
      localStorage.setItem('dpc_bible_anchor_date',anchor==='legacy'?'2026-09-13':'2026-01-01');
      localStorage.setItem('dpc_bible_anchor_mode',anchor==='legacy'?'ends_on':'starts_on');
    }
  },anchor);
  await page.route('**/api/**',async route=>{
    const url=route.request().url();
    let json:any=[];
    if(url.includes('/auth/setup-status'))json={hasUsers:true,hasAdmin:true};
    else if(url.includes('/auth/me'))json={user:{id:1,name:'Test Reader',role_name:'Member',ministries:[]}};
    else if(url.includes('/reports/dashboard'))json={metrics:{},ministry_breakdown:[]};
    else if(url.includes('/settings/general'))json={settings:{},list:[]};
    else if(url.includes('/notifications'))json={items:[],unread_count:0};
    await route.fulfill({json});
  });
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Read Through the Entire Bible in 1 Year',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'365-Day Daily Schedule Plan',exact:true}).click();
}

for(const anchor of ['default','legacy'] as const)test(`Day 1 displays Genesis 1–3 with ${anchor} settings`,async({page})=>{
  await openReading(page,anchor);
  const readings=page.locator('main h3');
  await expect(readings.filter({hasText:/^Genesis 1–3$/})).toBeVisible();
  await expect(readings.filter({hasText:/^Genesis 4–6$/})).toBeVisible();
  await expect(readings.filter({hasText:/^Genesis 10–14$/})).toBeVisible();
  await expect(page.getByText('Day 1',{exact:true})).toBeVisible();
});

test('calibration controls are removed from both reading views',async({page})=>{
  await openReading(page,'default');
  await expect(page.getByRole('button',{name:'Calibrate Schedule',exact:true})).toHaveCount(0);
  await page.locator('[data-guide="reading-photo"]').click();
  await expect(page.getByRole('button',{name:'Calibrate Schedule',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Print Sheet',exact:true}).first()).toBeVisible();
});
