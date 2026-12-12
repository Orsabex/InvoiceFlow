// Platform-owner admin: plan assignment, suspension (new issuing blocked, offline invoices still accepted), audit, no business data exposed.
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = []; const ok = (c, m) => { c ? pass++ : fail++; log.push((c ? 'PASS ' : 'FAIL ') + m); };
(async () => {
  await new Promise(r => srv.listen(5196, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 } }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5196/'); await page.waitForSelector('text=Sign in');
  const btn = t => page.locator('button', { hasText: t }).first();
  const db = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__db)));
  const nav = t => page.locator('nav button', { hasText: new RegExp('^' + t + '$') }).click();
  const invoice = async (n) => { await page.locator('label:text-is("Description #1") + input').fill('Service ' + n); await page.locator('label:text-is("Price") + input').fill('100'); await btn('Issue').click(); };
  const reasonBox = () => page.locator('label:has-text("Reason (kept in the audit log)") + input').first();

  await page.fill('input[type=email]', 'a@b.com'); await page.fill('input[type=password]', 'secret1'); await btn('Sign in').click();
  await page.waitForSelector('text=Set up your business'); await page.locator('input').first().fill('Acme Pharma'); await btn('Create').click(); await page.waitForSelector('nav');
  ok(await page.locator('nav button', { hasText: /^admin$/ }).count() === 0, 'a normal customer does not see the admin tab');
  await nav('invoice'); await page.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('if_cache_') && JSON.parse(localStorage[k]).deviceCode));

  await page.evaluate(() => { window.__db.is_admin = true; localStorage.setItem('fake_db', JSON.stringify(window.__db)); }); await page.reload(); await page.waitForSelector('nav');
  await nav('admin'); await page.waitForSelector('text=Platform admin'); await page.waitForSelector('text=Acme Pharma');
  ok(true, 'platform admin sees the admin tab and the account summary');
  ok(!(await page.content()).includes('Service ') && await page.locator('text=invoices this month').count() >= 1, 'panel shows counts only (no invoice contents)');

  await btn('Apply plan').click(); ok(await page.locator('text=A reason is required').count() === 1, 'admin action without a reason is refused');
  await page.locator('div:has(> label:text-is("Plan")) > select').first().selectOption('plus'); await reasonBox().fill('pilot customer'); await btn('Apply plan').click();
  await page.waitForSelector('text=Plan updated'); ok((await db()).subs[(await db()).organizations[0].id].plan === 'plus', 'plan assigned via admin rpc');
  await page.waitForSelector('text=Plan plus'); ok(true, 'panel reflects the new plan');
  await page.waitForSelector('text=set_plan · pilot customer'); ok(true, 'action appears in the audit log with its reason');

  await reasonBox().fill('unpaid invoice'); await btn('Suspend').click(); await page.waitForSelector('text=Account suspended');
  ok((await db()).organizations[0].status === 'suspended', 'account suspended');
  await nav('invoice'); await invoice('blocked'); await page.waitForSelector('text=Account suspended. You can still view');
  ok((await db()).documents.length === 0 || (await db()).documents.every(d => d.status !== 'issued'), 'suspended: new online invoice is blocked');

  // power cut while suspended: an invoice handed to a customer is still accepted on sync
  await ctx.setOffline(true); await page.waitForSelector('[role=status]:has-text("Offline")'); await invoice('offline'); await page.waitForSelector('text=Issued offline INV-D1-00001');
  await ctx.setOffline(false); await page.waitForFunction(() => window.__db.documents.some(d => d.doc_no === 'INV-D1-00001' && d.status === 'issued'), null, { timeout: 15000 });
  ok(true, 'suspended: an offline invoice already delivered to a customer is still accepted on sync');

  await nav('admin'); await reasonBox().fill('paid'); await btn('Reactivate').click(); await page.waitForSelector('text=Account reactivated');
  await nav('invoice'); await invoice('again'); await page.waitForSelector('text=/Issued INV-/'); ok(true, 'after reactivation online issuing works again');

  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
