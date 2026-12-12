// Grouped sales report in a real browser: Customer > Product with subtotals, cancelled excluded, CSV download, print footer.
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = []; const ok = (c, m) => { c ? pass++ : fail++; log.push((c ? 'PASS ' : 'FAIL ') + m); };
(async () => {
  await new Promise(r => srv.listen(5194, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, acceptDownloads: true }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5194/'); await page.waitForSelector('text=Sign in');
  const F = l => page.locator(`div:has(> label:text-is("${l}")) > input`).first();
  const btn = t => page.locator('button', { hasText: t }).first();
  const nav = t => page.locator('nav button', { hasText: new RegExp('^' + t + '$') }).click();
  const custSel = () => page.locator('select:has(option:text("Walk-in / none"))'); const prodSel = () => page.locator('select:has(option:text("Custom item / service"))');

  await page.fill('input[type=email]', 'a@b.com'); await page.fill('input[type=password]', 'secret1'); await btn('Sign in').click();
  await page.waitForSelector('text=Set up your business'); await page.locator('input').first().fill('Acme Pharma'); await btn('Create').click(); await page.waitForSelector('nav');
  await nav('products');
  for (const [sku, name, price] of [['128004', 'SIDOCAM 20MG TAB 20,S', '100'], ['128036', 'STARK-D CAP 30s', '50']]) { await F('SKU').fill(sku); await F('Name').fill(name); await F('Sale price').fill(price); await btn('Add product').click(); await page.waitForSelector(`text=${name}`); }
  await nav('stock');
  for (const name of ['SIDOCAM 20MG TAB 20,S', 'STARK-D CAP 30s']) { await page.locator('select').first().selectOption({ label: name }); await F('Qty').fill('100'); await btn('Receive').click(); await page.waitForSelector('text=Stock received'); await page.waitForTimeout(80); }
  await nav('invoice'); await page.waitForSelector('option:text("SIDOCAM 20MG TAB 20,S")', { state: 'attached' });
  for (const n of ['Ali Store', 'Bashir Traders']) { await page.locator('input[placeholder="Quick add customer"]').fill(n); await btn('Add').click(); await page.waitForSelector(`option:text("${n}")`, { state: 'attached' }); }
  const sale = async (cust, prod, qty) => { await custSel().selectOption({ label: cust }); await prodSel().selectOption({ label: prod }); await page.locator('label:text-is("Qty") + input').fill(String(qty)); await btn('Issue').click(); await page.waitForSelector('text=/Issued INV-/'); await page.waitForTimeout(150); };
  await sale('Ali Store', 'SIDOCAM 20MG TAB 20,S', 2); await sale('Ali Store', 'STARK-D CAP 30s', 3); await sale('Bashir Traders', 'SIDOCAM 20MG TAB 20,S', 1); await sale('Bashir Traders', 'STARK-D CAP 30s', 1);
  await nav('documents'); await page.waitForSelector('text=INV-00004'); await page.locator('div.line:has-text("INV-00004") button:has-text("Cancel…")').click();
  await page.locator('label:has-text("Reason for cancelling") + input').fill('entered by mistake'); await btn('Confirm cancel').click(); await page.waitForSelector('text=cancelled');

  await nav('reports'); await F('From').fill('2026-11-01'); await F('To').fill('2026-11-30'); await btn('Run report').click(); await page.waitForSelector('text=Report Total');
  const text = await page.locator('table').innerText();
  ok(text.includes('Total for Customer: Ali Store') && text.includes('Total for Customer: Bashir Traders'), 'customer subtotals are shown');
  ok(text.includes('128004 / SIDOCAM 20MG TAB 20,S') && text.includes('128036 / STARK-D CAP 30s'), 'product labels use the "code / NAME" format');
  const rowOf = async label => (await page.locator(`tr:has-text("${label}")`).first().innerText()).replace(/\s+/g, ' ');   // Intl puts a non-breaking space after "Rs"
  ok((await rowOf('Total for Customer: Ali Store')).includes('350.00'), 'Ali Store subtotal = 2 x 100 + 3 x 50 = 350');
  ok((await rowOf('Total for Customer: Bashir Traders')).includes('100.00'), 'Bashir subtotal = 100 (his cancelled invoice is excluded)');
  const total = await rowOf('Report Total'); ok(total.includes('450.00') && total.includes('6'), 'report total = 450.00 and 6 units');
  ok(await page.locator('text=/Printed by: a@b.com/').count() >= 1, 'footer shows who printed it');

  await page.locator('select:has(option:text("Product, then customer"))').selectOption('product>customer'); await btn('Run report').click(); await page.waitForSelector('text=Total for Product: 128004 / SIDOCAM 20MG TAB 20,S');
  ok((await rowOf('Report Total')).includes('450.00'), 'regrouping by product keeps the same grand total');
  await page.locator('select:has(option:text("Product, then customer"))').selectOption('customer>product'); await btn('Run report').click(); await page.waitForSelector('text=Report Total');

  const [dl] = await Promise.all([page.waitForEvent('download'), btn('Export CSV').click()]); const csv = fs.readFileSync(await dl.path(), 'utf8');
  ok(dl.suggestedFilename() === 'sales-report-2026-11-01-to-2026-11-30.csv' && csv.startsWith('Customer,Product,Qty,Net,Tax,Total') && csv.includes('Ali Store,"128004 / SIDOCAM 20MG TAB 20,S",2,200.00,0.00,200.00') && csv.includes('Report Total'), 'CSV download has the grouped rows and the total');
  await btn('Print / PDF').click(); const sd = await page.evaluate(() => [...document.querySelectorAll('iframe')].pop()?.srcdoc ?? '');
  ok(sd.includes('Printed by: a@b.com') && sd.includes('Total for Customer: Ali Store') && sd.includes('Report Total'), 'print view includes subtotals, total and "Printed by"');

  await F('From').fill('2027-01-01'); await F('To').fill('2027-01-31'); await btn('Run report').click(); await page.waitForSelector('text=No sales in this period'); ok(true, 'empty period shows a clear message');
  await F('From').fill('2026-12-01'); await F('To').fill('2026-11-01'); await btn('Run report').click(); await page.waitForSelector('text=start date is after the end date'); ok(true, 'reversed dates are rejected');

  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
