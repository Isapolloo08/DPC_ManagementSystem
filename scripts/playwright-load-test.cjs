// Authenticated, real-API load test. No route fulfillment or mocked responses.
const { chromium, request, expect: baseExpect } = require('@playwright/test');
const expect = baseExpect.configure({ timeout: 30000 });
const { Client } = require('pg');
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
require('dotenv').config({ path: '.env', quiet: true });
require('dotenv').config({ path: 'server/.env', quiet: true });
const api = process.env.PLAYWRIGHT_API_URL || 'http://127.0.0.1:4000';
const web = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const seconds = Number(process.env.LOAD_DURATION_SECONDS || 15);
const browserLevels = (process.env.LOAD_BROWSER_USERS || '5,15,25').split(',').map(Number);
const apiLevels = (process.env.LOAD_API_USERS || '10,25,50,100').split(',').map(Number);
const endpoints = [
  '/api/auth/me', '/api/reports/dashboard', '/api/members?page=1&limit=20',
  '/api/members?page=1&limit=20&search=LOADTEST-1K', '/api/households?page=1&limit=20',
  '/api/events?page=1&limit=20', '/api/groups?page=1&limit=20',
  '/api/study-topics?page=1&limit=20', '/api/attendance/today',
  '/api/attendance/roster', '/api/duty/teams', '/api/duty/schedule',
  '/api/dishwashing/teams', '/api/dishwashing/schedule',
  '/api/communications/announcements?page=1&limit=20', '/api/planned-visits?page=1&limit=20',
  '/api/services', '/api/notifications', '/api/audit?page=1&limit=20',
];
const output = path.resolve('test-results/load-test');
fs.mkdirSync(output, { recursive: true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const percentile = (values, p) => values.length ? Math.round([...values].sort((a,b) => a-b)[Math.ceil(values.length * p) - 1]) : null;
function summarize(samples) {
  const ok = samples.filter(s => s.status >= 200 && s.status < 300);
  const statuses = {};
  for (const s of samples) statuses[s.status] = (statuses[s.status] || 0) + 1;
  return { requests: samples.length, successful: ok.length, errors: samples.length - ok.length, statuses,
    successP50Ms: percentile(ok.map(s => s.ms), .5), successP95Ms: percentile(ok.map(s => s.ms), .95), successP99Ms: percentile(ok.map(s => s.ms), .99) };
}
async function main() {
  for (const target of [api, web, process.env.DATABASE_URL]) {
    if (!['localhost','127.0.0.1','[::1]'].includes(new URL(target).hostname)) throw new Error('Local targets only.');
  }
  if (![...apiLevels, ...browserLevels].every(n => Number.isInteger(n) && n > 0 && n <= 100) || !(seconds >= 1 && seconds <= 120)) throw new Error('Invalid load parameters.');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const run = crypto.randomBytes(6).toString('hex');
  const users = [];
  const report = { timestamp: new Date().toISOString(), api, web, database: new URL(process.env.DATABASE_URL).pathname.slice(1),
    environment: { node: process.version, platform: process.platform, logicalCpus: os.cpus().length, ramGiB: Math.round(os.totalmem() / 1073741824 * 10) / 10 },
    methodology: 'Distinct temporary Admin accounts; locally signed 1-hour sessions, normal auth middleware and database permissions. Login/password hashing excluded. GET workloads only; no mocked API responses. Separate shared-IP and trusted-proxy distinct-IP scenarios; existing rate limits remain active. Client and server run on the same machine; development client.',
    thresholds: { successfulApiP95Ms: 1000, browserJourneyMs: 30000, errors: 0 }, stages: [] };
  let browser;
  try {
    report.dataset = (await db.query('SELECT (SELECT count(*) FROM members)::int members, (SELECT count(*) FROM events)::int events, (SELECT count(*) FROM attendance)::int attendance, (SELECT count(*) FROM bible_study_groups)::int study_groups')).rows[0];
    const role = (await db.query("SELECT id FROM roles WHERE name='Admin'")).rows[0];
    if (!role) throw new Error('Admin role missing.');
    const totalUsers = Math.max(25, ...browserLevels, ...apiLevels);
    const inserted = await db.query(`INSERT INTO users (name,username,email,password_hash,role_id)
      SELECT 'PERFTEST ' || $1 || ' ' || n, 'perftest-' || $1 || '-' || n,
      'perftest.' || $1 || '.' || n || '@example.invalid', $2, $3
      FROM generate_series(1,$4::int) n RETURNING id`, [run, '!unusable-random-' + crypto.randomBytes(48).toString('hex'), role.id, totalUsers]);
    for (const { id } of inserted.rows) users.push({ id, token: jwt.sign({ id }, process.env.JWT_SECRET?.trim() || 'development-only-change-me', { expiresIn: '1h' }) });
    // A preflight with a separate synthetic proxy IP avoids counting 401/404 as throughput.
    const probe = await request.newContext({ baseURL: api, extraHTTPHeaders: { Authorization: `Bearer ${users[0].token}`, 'X-Forwarded-For': '198.18.0.1' } });
    report.preflight = [];
    for (const endpoint of endpoints) {
      const r = await probe.get(endpoint);
      report.preflight.push({ endpoint, status: r.status() });
      if (!r.ok()) throw new Error(`Preflight ${r.status()} ${endpoint}: ${(await r.text()).slice(0,150)}`);
    }
    await probe.dispose();
    console.log(`Preflight passed: ${endpoints.length} real endpoints, ${users.length} distinct test users.`);
    async function apiStage(concurrency, shared, stageNumber) {
      const samples = [];
      const contexts = await Promise.all(users.slice(0, concurrency).map(u => request.newContext({ baseURL: api, timeout: 20000,
        extraHTTPHeaders: { Authorization: `Bearer ${u.token}`, 'X-Forwarded-For': shared ? '198.18.1.1' : `198.18.${stageNumber}.${users.indexOf(u) + 1}` } })));
      const start = performance.now();
      try {
        await Promise.all(contexts.map(async (context, userIndex) => {
          let iteration = 0;
          while (performance.now() - start < seconds * 1000) {
            const endpoint = endpoints[(iteration++ + userIndex) % endpoints.length];
            const t = performance.now();
            try {
              const r = await context.get(endpoint);
              const body = await r.body();
              let invalidJson = false;
              if (r.ok()) { try { JSON.parse(body.toString()); } catch { invalidJson = true; } }
              samples.push({ endpoint, status: invalidJson ? 'invalid-json' : r.status(), ms: performance.now() - t });
              await r.dispose();
            } catch { samples.push({ endpoint, status: 'transport-error', ms: performance.now() - t }); }
            await sleep(250); // Active users with think time, one request in flight per user.
          }
        }));
      } finally { await Promise.all(contexts.map(c => c.dispose())); }
      const elapsed = performance.now() - start;
      const result = { kind: shared ? 'api-shared-ip' : 'api-distinct-proxy-ip', users: concurrency, durationSeconds: Math.round(elapsed / 100) / 10,
        ...summarize(samples), successfulRequestsPerSecond: Math.round(samples.filter(s => typeof s.status === 'number' && s.status < 300).length / elapsed * 10000) / 10,
        endpoints: endpoints.map(endpoint => ({ endpoint, ...summarize(samples.filter(s => s.endpoint === endpoint)) })) };
      result.passed = result.errors === 0 && result.successP95Ms <= 1000;
      report.stages.push(result);
      fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2));
      console.log(JSON.stringify({ ...result, endpoints: undefined }));
    }
    browser = await chromium.launch({ headless: true });
    for (const [stageIndex, concurrency] of browserLevels.entries()) {
      const samples = [], journeys = [], failures = [], pageErrors = [], unexpectedWrites = [];
      const contexts = await Promise.all(users.slice(0, concurrency).map((u, i) => browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', extraHTTPHeaders: { 'X-Forwarded-For': `198.19.${stageIndex + 1}.${i + 1}` } })));
      const start = performance.now();
      await Promise.all(contexts.map(async (context, i) => {
        const u = users[i];
        const begun = performance.now();
        try {
          await context.addInitScript(({ token, api, id }) => {
            localStorage.setItem('chms_token', token);
            localStorage.setItem('dpc_server_ip', api);
            localStorage.setItem(`dpc_help_welcome_v1:${id}:Admin`, 'seen');
            sessionStorage.setItem('dpc_intro_shown', 'true');
          }, { token: u.token, api, id: u.id });
          const page = await context.newPage();
          page.setDefaultTimeout(30000);
          page.on('pageerror', e => pageErrors.push(e.message));
          page.on('response', response => {
            if (response.url().startsWith(api + '/api/')) {
              const timing = response.request().timing();
              samples.push({ endpoint: new URL(response.url()).pathname, status: response.status(), ms: Math.max(0, timing.responseStart) });
            }
          });
          page.on('requestfailed', r => { if (r.url().startsWith(api + '/api/') && r.failure()?.errorText !== 'net::ERR_ABORTED') failures.push(r.failure()?.errorText); });
          await page.route(api + '/api/**', route => {
            if (!['GET','HEAD','OPTIONS'].includes(route.request().method())) {
              unexpectedWrites.push(route.request().method() + ' ' + new URL(route.request().url()).pathname);
              return route.abort();
            }
            return route.continue();
          });
          await page.goto(web, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await expect(page.getByTitle('Members & Families', { exact: true })).toBeVisible();
          await page.getByTitle('Members & Families', { exact: true }).click();
          const search = page.getByRole('textbox', { name: 'Search members' });
          await expect(search).toBeVisible();
          await search.fill('LOADTEST-1K');
          await expect(page.locator('main tbody tr').first()).toBeVisible();
          await expect(page.locator('main tbody tr').first()).toContainText('LOADTEST-1K');
          await sleep(500);
          await page.getByTitle('Calendar', { exact: true }).click();
          await expect(page.getByRole('heading', { name: 'Church calendar', exact: true })).toBeVisible();
          await page.getByTitle('Next Month', { exact: true }).click();
          await page.getByTitle('Bible Study Groups', { exact: true }).click();
          await expect(page.locator('main')).toContainText('LOADTEST-1K', { timeout: 30000 });
          if (i === 0) await page.screenshot({ path: path.join(output, `browser-${concurrency}-users.png`) });
          journeys.push({ user: i + 1, ok: true, ms: performance.now() - begun });
        } catch (e) { journeys.push({ user: i + 1, ok: false, ms: performance.now() - begun, error: e.message.slice(0,500) }); }
      }));
      await Promise.all(contexts.map(c => c.close()));
      const result = { kind: 'browser-distinct-proxy-ip', users: concurrency, durationSeconds: Math.round((performance.now() - start) / 100) / 10,
        journeysPassed: journeys.filter(j => j.ok).length, journeyP95Ms: percentile(journeys.map(j => j.ms), .95),
        network: summarize(samples), pageErrors: [...new Set(pageErrors)], transportErrors: failures, unexpectedWrites,
        failures: journeys.filter(j => !j.ok) };
      result.passed = result.journeysPassed === concurrency && result.pageErrors.length === 0 && failures.length === 0 && unexpectedWrites.length === 0 && result.network.errors === 0 && result.journeyP95Ms <= 30000;
      report.stages.push(result);
      fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2));
      console.log(JSON.stringify(result));
    }
    await browser.close(); browser = null;
    // Shared NAT/proxy IP is measured independently of distinct LAN/proxy clients.
    if (process.env.LOAD_SKIP_API !== '1') {
      await apiStage(25, true, 1);
      for (const [i, concurrency] of apiLevels.entries()) await apiStage(concurrency, false, i + 10);
    }
  } finally {
    if (browser) await browser.close();
    if (users.length) {
      await db.query('DELETE FROM users WHERE id=ANY($1::int[]) AND username LIKE $2', [users.map(u => u.id), `perftest-${run}-%`]);
      report.temporaryAccountsRemoved = Number((await db.query('SELECT count(*) FROM users WHERE username LIKE $1', [`perftest-${run}-%`])).rows[0].count) === 0;
    }
    await db.end();
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2));
  }
  console.log('Report: ' + path.join(output, 'results.json'));
  if (report.stages.some(s => !s.passed)) process.exitCode = 1;
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
