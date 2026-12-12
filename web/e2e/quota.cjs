// Plan limit + offline: online is blocked at the limit, offline keeps working within a bounded grace, overage is accepted + flagged on sync.
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = []; const ok = (c, m) => { c ? pass++ : fail++; log.push((c ? 'PASS ' : 'FAIL ') + m); };
(async () => {
  await new Promise(r => srv.listen(5197, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 } }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5197/'); await page.waitForSelector('text=Sign in');
  const btn = t => page.locator('button', { hasText: t }).first();
  const db = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__db)));
  const nav = t => page.locator('nav button', { hasText: new RegExp('^' + t + '$') }).click();
  const invoice = async (n) => { await page.locator('label:text-is("Description #1") + input').fill('Service ' + n); await page.locator('label:text-is("Price") + input').fill('100'); await btn('Issue').click(); };
  const cacheInvoices = () => page.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('if_cache_')); return k ? JSON.parse(localStorage[k]).ent?.usage?.invoices ?? null : null; });

  await page.fill('input[type=email]', 'a@b.com'); await page.fill('input[type=password]', 'secret1'); await btn('Sign in').click();
  await page.waitForSelector('text=Set up your business'); await page.locator('input').first().fill('Quota Co'); await btn('Create').click(); await page.waitForSelector('nav');
  await page.evaluate(() => { window.__db.limit = 2; localStorage.setItem('fake_db', JSON.stringify(window.__db)); });  // tiny plan limit for the test
  await nav('invoice'); await page.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('if_cache_') && JSON.parse(localStorage[k]).deviceCode && JSON.parse(localStorage[k]).ent));
  ok(true, 'plan (entitlements) cached together with the device code');

  await invoice(1); await page.waitForSelector('text=Issued INV-00001'); await invoice(2); await page.waitForSelector('text=Issued INV-00002');
  await page.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('if_cache_') && JSON.parse(localStorage[k]).ent?.usage?.invoices === 2));
  ok(true, 'two invoices issued online within the limit');
  await invoice(3); await page.waitForSelector('text=Plan limit reached'); ok((await db()).documents.length === 2, 'third online invoice is blocked at the limit (no draft left behind)');
  ok(await page.locator('text=Plan limit reached').count() >= 1, 'upgrade message and banner are shown');

  // power cut: offline keeps working within a bounded grace (3 for a limit of 2)
  await ctx.setOffline(true); await page.waitForSelector('[role=status]:has-text("Offline")');
  for (let i = 1; i <= 3; i++) { await invoice('o' + i); await page.waitForSelector(`text=Issued offline INV-D1-0000${i}`); }
  ok(true, 'offline: three invoices still issued past the limit (grace) so the business keeps running');
  await invoice('o4'); await page.waitForSelector('text=offline allowance is used up'); ok(true, 'offline: 4th is refused with a clear "reconnect or upgrade" message (grace is bounded)');

  // reconnect: all delivered invoices are accepted and flagged, never rejected
  await ctx.setOffline(false); await page.waitForFunction(() => window.__db.documents.length === 5, null, { timeout: 15000 });
  const s = await db();
  ok(s.documents.every(d => d.status === 'issued'), 'sync: every offline invoice already given to customers was accepted');
  ok(s.documents.filter(d => d.over_plan_limit).length === 3 && s.sync_conflicts.length === 0, 'sync: the 3 over-limit invoices are flagged over_plan_limit, none rejected');
  await page.waitForFunction(() => !document.querySelector('[role=status]')); await page.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('if_cache_') && JSON.parse(localStorage[k]).ent?.usage?.invoices === 5));
  await nav('documents'); await nav('invoice'); await page.waitForSelector('text=Plan limit reached');
  ok(await page.locator('text=5 of 2 invoices this month').count() >= 1, 'banner shows usage 5 of 2 after sync');
  await invoice('after'); await page.waitForSelector('text=Plan limit reached (5 of 2'); ok((await db()).documents.length === 5, 'new online invoice is blocked again until upgrade / next month');

  await nav('settings'); await page.waitForSelector('text=Offline billing, printing and exporting stay available on every plan');
  ok(await page.locator('text=Free · invoices this month: 5 of 2').count() === 1 && await page.locator('text=PKR 1,499 / month').count() === 1 && await page.locator('text=Franchise').count() >= 1 && await page.locator('text=Ultra').count() === 0, 'settings plan card shows usage, 4 public plans with PKR prices, and hides the custom plan');

  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); await page.screenshot({ path: ROOT + '/quota.png' }); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
