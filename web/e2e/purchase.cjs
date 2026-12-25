// Stock write-off / count correction in a real browser (remove_stock against the fake backend).
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = []; const ok = (c, m) => { c ? pass++ : fail++; log.push((c ? 'PASS ' : 'FAIL ') + m); };
const norm = t => t.replace(/\s+/g, ' ');   // Intl uses a non-breaking space after "Rs"
(async () => {
  await new Promise(r => srv.listen(5195, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, acceptDownloads: true }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5195/'); await page.waitForSelector('text=Sign in');
  const F = l => page.locator(`div:has(> label:text-is("${l}")) > input`).first();
  const btn = t => page.locator('button', { hasText: t }).first();
  const nav = t => page.locator('nav button', { hasText: new RegExp('^' + t + '$') }).click();
  const kind = k => page.locator('select:has(option:text("Receivables ageing"))').selectOption(k);
  const row = async l => norm(await page.locator(`tr:has-text("${l}")`).first().innerText());
  const csvOf = async clickText => { const [dl] = await Promise.all([page.waitForEvent('download'), btn(clickText).click()]); return fs.readFileSync(await dl.path(), 'utf8'); };

  await page.fill('input[type=email]', 'a@b.com'); await page.fill('input[type=password]', 'secret1'); await btn('Sign in').click();
  await page.waitForSelector('text=Set up your business'); await page.locator('input').first().fill('Acme Pharma'); await btn('Create').click(); await page.waitForSelector('nav');

  await nav('products'); await F('SKU').fill('S1'); await F('Name').fill('Linzy'); await F('Sale price').fill('210');
  await page.locator('label:has-text("Track batches") input').check(); await page.locator('label:has-text("Has expiry") input').check(); await btn('Add product').click(); await page.waitForSelector('text=Linzy');
  await nav('purchase');
  await page.locator('input[placeholder="Quick add supplier"]').fill('Acme Pharma'); await btn('Add supplier').click(); await page.waitForFunction(() => [...document.querySelectorAll('option')].some(o => o.textContent === 'Acme Pharma')); ok(true, 'quick-added supplier appears in the list');
  await page.locator('select:has(option:text("Select product"))').first().selectOption({ label: 'Linzy' }); await F('Qty').fill('20'); await F('Unit cost').fill('50');
  ok(norm(await page.locator('b:has-text("Total")').innerText()).includes('1,000.00'), 'total updates live: 20 x 50 = Rs 1,000.00');
  await btn('Receive and post purchase').click(); await page.waitForSelector('text=Line 1: batch number is required for Linzy.'); ok(true, 'missing batch number is refused before anything is sent');
  ok((await page.evaluate(() => window.__db.calls.filter(c => c.rpc === 'ensure_batch').length)) === 0, 'no request was sent for the refused purchase');
  await F('Batch no').fill('P1'); await F('Expiry').fill('2028-06-01'); await btn('Receive and post purchase').click(); await page.waitForSelector('text=Posted PI-00001');
  const s1 = await page.evaluate(() => ({ docs: window.__db.documents.filter(d => d.doc_type === 'purchase_invoice').map(d => [d.status, d.grand_total, !!d.party_id]), lv: window.__db.stock_levels.map(r => r.qty), nb: window.__db.batches.length, eb: window.__db.calls.filter(c => c.rpc === 'ensure_batch').map(c => [c.args.p_batch_no, c.args.p_expiry]) }));
  ok(JSON.stringify(s1.docs) === '[["issued",1000,true]]', 'purchase invoice issued for the supplier, total 1000: ' + JSON.stringify(s1.docs)); ok(s1.lv.join() === '20' && s1.nb === 1, 'stock level 20 in one new batch');
  ok(JSON.stringify(s1.eb) === '[["P1","2028-06-01"]]', 'batch request carried number and expiry');
  await page.locator('select:has(option:text("Select product"))').first().selectOption({ label: 'Linzy' }); await F('Qty').fill('5'); await F('Unit cost').fill('50'); await F('Batch no').fill('P1'); await F('Expiry').fill('2028-06-01');
  await btn('Receive and post purchase').click(); await page.waitForSelector('text=Posted PI-00002');
  const s2 = await page.evaluate(() => ({ lv: window.__db.stock_levels.map(r => r.qty), nb: window.__db.batches.length })); ok(s2.lv.join() === '25' && s2.nb === 1, 'same batch again adds to it (25), no duplicate batch');
  await page.locator('select:has(option:text("Select product"))').first().selectOption({ label: 'Linzy' }); await F('Qty').fill('1'); await F('Unit cost').fill('50'); await F('Batch no').fill('P1'); await F('Expiry').fill('2029-01-01');
  await btn('Receive and post purchase').click(); await page.waitForSelector('text=different expiry date');
  ok((await page.evaluate(() => window.__db.documents.filter(d => d.doc_type === 'purchase_invoice').length)) === 2, 'a batch with a different expiry is refused and no extra document is created');
  await nav('stock'); await page.waitForSelector('text=batch P1'); ok(norm(await page.locator('div.line:has-text("batch P1")').first().innerText()).includes('25'), 'Stock tab shows batch P1 with 25');
  await nav('reports'); await kind('movements'); await page.locator('select:has(option:text("Linzy"))').selectOption({ label: 'Linzy' }); await F('From').fill('2000-01-01'); await F('To').fill('2099-12-31'); await btn('Show history').click(); await page.waitForSelector('tr:has-text("Closing quantity")');
  ok((await page.locator('tr:has-text("Purchase")').count()) === 2 && (await row('Closing quantity')).includes('25'), 'movements report lists two Purchase rows and closes at 25');
  await nav('reports'); await kind('statement'); await page.locator('select:has(option[value="supplier"])').selectOption('supplier');
  await page.locator('select:has(option:text("Acme Pharma"))').selectOption({ label: 'Acme Pharma' }); await F('From').fill('2000-01-01'); await F('To').fill('2099-12-31'); await btn('Show statement').click(); await page.waitForSelector('tr:has-text("Closing balance")');
  const sc = await row('Closing balance'); ok(sc.includes('1,250.00'), 'Supplier statement: we owe Acme Pharma 1,250.00 (purchases 1,000 + 250): ' + sc);
  ok((await page.locator('tbody tr').count()) === 4 && (await page.locator('text=Purchase invoice').count()) === 2, 'the statement lists the two purchase invoices');
  ok((await page.locator('text=You owe the supplier this amount.').count()) === 1, 'the wording says you owe the supplier');
  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
