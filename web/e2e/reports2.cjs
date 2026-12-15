// Receivables ageing and Stock & expiry reports in a real browser.
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = []; const ok = (c, m) => { c ? pass++ : fail++; log.push((c ? 'PASS ' : 'FAIL ') + m); };
const norm = t => t.replace(/\s+/g, ' ');   // Intl uses a non-breaking space after "Rs"
(async () => {
  await new Promise(r => srv.listen(5193, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, acceptDownloads: true }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5193/'); await page.waitForSelector('text=Sign in');
  const F = l => page.locator(`div:has(> label:text-is("${l}")) > input`).first();
  const btn = t => page.locator('button', { hasText: t }).first();
  const nav = t => page.locator('nav button', { hasText: new RegExp('^' + t + '$') }).click();
  const kind = k => page.locator('select:has(option:text("Receivables ageing"))').selectOption(k);
  const row = async l => norm(await page.locator(`tr:has-text("${l}")`).first().innerText());
  const csvOf = async clickText => { const [dl] = await Promise.all([page.waitForEvent('download'), btn(clickText).click()]); return fs.readFileSync(await dl.path(), 'utf8'); };

  await page.fill('input[type=email]', 'a@b.com'); await page.fill('input[type=password]', 'secret1'); await btn('Sign in').click();
  await page.waitForSelector('text=Set up your business'); await page.locator('input').first().fill('Acme Pharma'); await btn('Create').click(); await page.waitForSelector('nav');

  // ── stock & expiry ──
  await nav('products'); await F('SKU').fill('128004'); await F('Name').fill('SIDOCAM'); await F('Sale price').fill('100');
  await page.locator('label:has-text("Track batches") input').check(); await page.locator('label:has-text("Has expiry") input').check(); await btn('Add product').click(); await page.waitForSelector('text=SIDOCAM');
  await nav('stock');
  for (const [no, exp, q, cost] of [['B-OLD', '2026-01-01', '10', '5'], ['B-SOON', '2026-12-20', '5', '8'], ['B-LATE', '2028-01-01', '20', '10']]) {
    await page.locator('select').first().selectOption({ label: 'SIDOCAM' }); await F('Qty').fill(q); await F('Batch no').fill(no); await F('Expiry').fill(exp); await F('Cost').fill(cost);
    await btn('Receive').click(); await page.waitForSelector('text=Stock received'); await page.waitForTimeout(80);
  }
  await nav('reports'); await kind('stock'); await F('As of').fill('2026-11-27'); await btn('Run report').click(); await page.waitForSelector('text=Total stock value');
  const sum = norm(await page.locator('div.line:has-text("Total stock value")').innerText());
  ok(sum.includes('Expired: 10 units · Rs 50.00') && sum.includes('Near expiry (90 days): 5 units · Rs 40.00') && sum.includes('Total stock value: Rs 290.00'), 'summary: expired 10 units Rs 50, near expiry 5 units Rs 40, total value Rs 290 (qty x batch cost)');
  ok((await row('B-OLD')).includes('EXPIRED') && (await row('B-SOON')).includes('Near expiry') && (await row('B-SOON')).includes('(23 d)') && (await row('B-LATE')).includes('OK'), 'each batch shows its status and days left');
  const order = await page.locator('tbody tr').allInnerTexts(); ok(order.findIndex(t => t.includes('B-OLD')) < order.findIndex(t => t.includes('B-SOON')) && order.findIndex(t => t.includes('B-SOON')) < order.findIndex(t => t.includes('B-LATE')), 'batches are listed earliest expiry first (FEFO order)');
  await page.locator('label:has-text("Only expired") input').check(); await btn('Run report').click(); await page.waitForTimeout(200);
  ok(await page.locator('tr:has-text("B-LATE")').count() === 0 && (await norm(await page.locator('div.line:has-text("Total stock value")').innerText())).includes('Rs 290.00'), 'at-risk filter hides healthy batches but keeps the true total value');
  const csv1 = await csvOf('Export CSV'); ok(csv1.startsWith('Item,Expiry,Qty,Status,Value at cost') && csv1.includes('128004 / SIDOCAM / B-OLD,2026-01-01,10,EXPIRED,50.00'), 'stock CSV has batch rows with expiry, status and value');
  await btn('Print / PDF').click(); const sd1 = await page.evaluate(() => [...document.querySelectorAll('iframe')].pop()?.srcdoc ?? ''); ok(sd1.includes('Stock and expiry') && sd1.includes('Printed by: a@b.com') && sd1.includes('Total stock value'), 'stock print view has totals and "Printed by"');

  // ── receivables ageing ──
  await nav('invoice'); await page.waitForSelector('option:text("SIDOCAM")', { state: 'attached' });
  for (const n of ['Ali Store', 'Bashir Traders']) { await page.locator('input[placeholder="Quick add customer"]').fill(n); await btn('Add').click(); await page.waitForSelector(`option:text("${n}")`, { state: 'attached' }); }
  const inv = async (cust, price) => { await page.locator('select:has(option:text("Walk-in / none"))').selectOption({ label: cust }); await page.locator('label:text-is("Description #1") + input').fill('Service'); await page.locator('label:text-is("Price") + input').fill(String(price)); await btn('Issue').click(); await page.waitForSelector('text=/Issued INV-/'); await page.waitForTimeout(150); };
  await inv('Ali Store', 200); await inv('Bashir Traders', 100);
  await nav('payments'); await page.locator('div.line:has-text("Ali Store") button:has-text("Receive payment")').click(); await F('Amount').fill('50'); await btn('Confirm').click();
  await page.waitForFunction(() => window.__db.documents.some(d => d.status === 'partially_paid'));
  await nav('reports'); await kind('ageing'); await F('As of').fill('2027-01-10'); await btn('Run report').click(); await page.waitForSelector('tr:has-text("Ali Store")');
  const cell = async (who, i) => norm(await page.locator(`tr:has-text("${who}") td`).nth(i).innerText());
  ok((await cell('Ali Store', 3)).includes('150.00') && (await cell('Bashir Traders', 3)).includes('100.00'), '46 days late -> both sit in the 31-60 column; Ali owes 150 after paying 50 of 200');
  ok(norm(await page.locator('tbody tr:last-child').innerText()).includes('250.00'), 'total row = 250.00');
  await F('As of').fill('2026-11-25'); await btn('Run report').click(); await page.waitForTimeout(250); ok((await cell('Ali Store', 1)).includes('150.00'), 'as of the issue date nothing is late: amount is in "Current"');
  await F('As of').fill('2027-03-10'); await btn('Run report').click(); await page.waitForTimeout(250); ok((await cell('Ali Store', 5)).includes('150.00'), '105 days late -> "90+" column');
  const csv2 = await csvOf('Export CSV'); ok(csv2.startsWith('Customer,Current,1-30,31-60,61-90,90+,Total') && csv2.includes('Ali Store,0.00,0.00,0.00,0.00,150.00,150.00'), 'ageing CSV has numeric buckets');
  await btn('Print / PDF').click(); const sd2 = await page.evaluate(() => [...document.querySelectorAll('iframe')].pop()?.srcdoc ?? ''); ok(sd2.includes('Receivables ageing') && sd2.includes('Ali Store') && sd2.includes('Printed by: a@b.com'), 'ageing print view');

  // ── customer statement ──
  await nav('reports'); await kind('statement'); const who = n => page.locator('select:has(option:text("Ali Store"))').selectOption({ label: n });
  await who('Ali Store'); await F('From').fill('2000-01-01'); await F('To').fill('2099-12-31'); await btn('Show statement').click(); await page.waitForSelector('tr:has-text("Closing balance")');
  const closeRow = async () => norm(await page.locator('tr:has-text("Closing balance")').innerText());
  const cr = await closeRow(); ok(cr.includes('200.00') && cr.includes('50.00') && cr.includes('150.00'), 'statement Ali Store: debit 200, credit 50, closing balance 150: ' + cr);
  ok((await page.locator('tbody tr').count()) === 4, 'statement rows = opening + invoice + payment + closing');
  ok(norm(await page.locator('tbody').innerText()).includes('Payment (cash)') || norm(await page.locator('tbody').innerText()).includes('Payment ('), 'payment line is listed');
  const csv3 = await csvOf('Export CSV'); ok(csv3.startsWith('Date,Ref,Type,Debit,Credit,Balance') && csv3.includes('Closing balance,,200.00,50.00,150.00'), 'statement CSV has numeric closing row');
  await btn('Print / PDF').click(); const sd3 = await page.evaluate(() => [...document.querySelectorAll('iframe')].pop()?.srcdoc ?? ''); ok(sd3.includes('Customer statement: Ali Store') && sd3.includes('Printed by: a@b.com'), 'statement print has title, customer and printed-by');
  await who('Bashir Traders'); await btn('Show statement').click(); await page.waitForTimeout(300); const cb = await closeRow(); ok(cb.includes('100.00') && !cb.includes('50.00'), 'Bashir: closing 100 and no payments: ' + cb);
  await F('From').fill('2000-01-01'); await F('To').fill('2000-12-31'); await btn('Show statement').click(); await page.waitForSelector('text=No activity in this period.'); ok(true, 'empty period says no activity');

  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
