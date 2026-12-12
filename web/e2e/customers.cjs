// Customers (region, phone, credit limit) + credit-limit warning online and offline + region report.
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = []; const ok = (c, m) => { c ? pass++ : fail++; log.push((c ? 'PASS ' : 'FAIL ') + m); };
const norm = t => t.replace(/\s+/g, ' ');
(async () => {
  await new Promise(r => srv.listen(5192, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 } }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5192/'); await page.waitForSelector('text=Sign in');
  const F = l => page.locator(`div:has(> label:text-is("${l}")) > input`).first();
  const btn = t => page.locator('button', { hasText: t }).first();
  const nav = t => page.locator('nav button', { hasText: new RegExp('^' + t + '$') }).click();
  const db = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__db)));
  const card = async n => norm(await page.locator(`div.line:has-text("${n}")`).last().innerText());
  const cust = () => page.locator('select:has(option:text("Walk-in / none"))');
  const cacheOwes = n => page.waitForFunction(([name, v]) => Object.keys(localStorage).some(k => k.startsWith('if_cache_') && (JSON.parse(localStorage[k]).parties.find(p => p.name === name) || {}).outstandingMinor === v), [n[0], n[1]]);
  const fill = async (c, price) => { await cust().selectOption({ label: c }); await page.locator('label:text-is("Description #1") + input').fill('Service'); await page.locator('label:text-is("Price") + input').fill(String(price)); };

  await page.fill('input[type=email]', 'a@b.com'); await page.fill('input[type=password]', 'secret1'); await btn('Sign in').click();
  await page.waitForSelector('text=Set up your business'); await page.locator('input').first().fill('Dist Co'); await btn('Create').click(); await page.waitForSelector('nav');

  await nav('customers'); ok(await btn('Add customer').isDisabled(), 'cannot add a customer without a name');
  await F('Name').fill('Ali Store'); await F('Phone').fill('0300'); await F('Region').fill('Lahore'); await F('Credit limit (0 = none)').fill('abc'); await btn('Add customer').click();
  ok(await page.locator('text=Credit limit must be a number').count() === 1, 'invalid credit limit is rejected with a message');
  await F('Credit limit (0 = none)').fill('300'); await btn('Add customer').click(); await page.waitForSelector('div.line:has-text("Ali Store")');
  await F('Name').fill('Bashir Traders'); await F('Region').fill('Karachi'); await btn('Add customer').click(); await page.waitForSelector('div.line:has-text("Bashir Traders")');
  ok((await card('Ali Store')).includes('Lahore · 0300') && (await card('Ali Store')).includes('Limit Rs 300.00') && (await card('Bashir Traders')).includes('Limit none'), 'customers show region, phone and credit limit');
  await page.locator('div.line:has-text("Ali Store") button:has-text("Edit")').click(); await F('Phone').fill('0301'); await btn('Save changes').click(); await page.waitForFunction(() => document.body.innerText.includes('0301'));
  ok((await db()).parties.find(p => p.name === 'Ali Store').phone === '0301', 'editing a customer saves the change');

  await nav('invoice'); await page.waitForSelector('option:text("Ali Store")', { state: 'attached' }); await page.waitForTimeout(300);
  await fill('Ali Store', 200); ok(await page.locator('text=Over credit limit').count() === 0 && await page.locator('text=Close to credit limit').count() === 0, '200 of a 300 limit: no warning');
  await btn('Issue').click(); await page.waitForSelector('text=/Issued INV-/'); await cacheOwes(['Ali Store', 20000]); ok(true, 'issuing updates what Ali owes (200)');
  await fill('Ali Store', 150); await page.waitForSelector('text=Over credit limit'); ok((await norm(await page.locator('div.line:has-text("Over credit limit")').innerText())).includes('over by Rs 50.00'), 'banner shows limit, balance and "over by Rs 50.00"');
  await btn('Issue').click(); await page.waitForSelector('text=Issue anyway?'); ok((await db()).documents.length === 1, 'over the limit: Issue asks first, nothing is issued yet');
  await btn('Cancel').click(); ok(await page.locator('text=Issue anyway?').count() === 0 && (await db()).documents.length === 1, 'cancel keeps the invoice un-issued');
  await btn('Issue').click(); await btn('Issue anyway').click(); await page.waitForFunction(() => window.__db.documents.length === 2); ok(true, '"Issue anyway" issues it (advisory warning, not a silent block)');
  await cacheOwes(['Ali Store', 35000]);
  await fill('Bashir Traders', 40); ok(await page.locator('text=Over credit limit').count() === 0, 'a customer with no limit gets no warning'); await btn('Issue').click(); await page.waitForFunction(() => window.__db.documents.length === 3);

  await ctx.setOffline(true); await page.waitForSelector('[role=status]:has-text("Offline")');
  await fill('Ali Store', 10); await page.waitForSelector('text=Over credit limit'); await btn('Issue').click(); await btn('Issue anyway').click(); await page.waitForSelector('text=Issued offline INV-D1-00001');
  ok(true, 'offline: the credit warning works from the cached balance and the invoice can still be issued');
  ok(await page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('if_cache_') && (JSON.parse(localStorage[k]).parties.find(p => p.name === 'Ali Store') || {}).outstandingMinor === 36000)), 'offline sale is added to the local balance (360) so the next one sees it');
  await ctx.setOffline(false); await page.waitForFunction(() => window.__db.documents.length === 4 && window.__db.documents.every(d => d.status === 'issued'), null, { timeout: 15000 });

  await nav('customers'); await page.waitForFunction(() => document.body.innerText.replace(/\s+/g, ' ').includes('owes Rs 360.00'));
  ok((await card('Ali Store')).includes('owes Rs 360.00 (over limit)') && (await card('Bashir Traders')).includes('owes Rs 40.00'), 'Customers tab shows what each customer owes and flags the one over the limit');

  await nav('reports'); await F('From').fill('2026-11-01'); await F('To').fill(new Date().toLocaleDateString('en-CA')); await page.locator('select:has(option:text("Region, then customer"))').selectOption('region>customer'); await btn('Run report').click(); await page.waitForSelector('text=Report Total');
  const lahore = norm(await page.locator('tr:has-text("Total for Region: Lahore")').first().innerText()); const karachi = norm(await page.locator('tr:has-text("Total for Region: Karachi")').first().innerText());
  ok(lahore.includes('360.00') && karachi.includes('40.00') && norm(await page.locator('tr:has-text("Report Total")').first().innerText()).includes('400.00'), 'sales report by Region > Customer: Lahore 360, Karachi 40, total 400');

  await page.locator('select:has(option:text("Region, customer, then product"))').selectOption('region>customer>product'); await btn('Run report').click(); await page.waitForSelector('text=Total for Customer: Ali Store');
  const trs = (await page.locator('tbody tr').allInnerTexts()).map(norm); const iC = trs.findIndex(t => t.includes('Total for Customer: Ali Store')); const iR = trs.findIndex(t => t.includes('Total for Region: Lahore'));
  ok(iC > -1 && iR > iC && trs[iC].includes('360.00') && trs[iR].includes('360.00') && trs.some(t => t.includes('Total for Region: Karachi') && t.includes('40.00')), 'Region > Customer > Product: customer subtotal, then region subtotal, then report total (like the competitor report)');
  ok(norm(await page.locator('tr:has-text("Report Total")').first().innerText()).includes('400.00'), 'the grand total is unchanged at 400'); await page.locator('table').scrollIntoViewIfNeeded(); await page.screenshot({ path: ROOT + '/report3.png' });
  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
