// Stock write-off / count correction in a real browser (remove_stock against the fake backend).
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = []; const ok = (c, m) => { c ? pass++ : fail++; log.push((c ? 'PASS ' : 'FAIL ') + m); };
const norm = t => t.replace(/\s+/g, ' ');   // Intl uses a non-breaking space after "Rs"
(async () => {
  await new Promise(r => srv.listen(5194, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, acceptDownloads: true }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5194/'); await page.waitForSelector('text=Sign in');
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
  await nav('stock'); await page.locator('select').first().selectOption({ label: 'Linzy' }); await F('Qty').fill('10'); await F('Batch no').fill('B1'); await F('Expiry').fill('2028-01-01'); await F('Cost').fill('5');
  await btn('Receive').click(); await page.waitForSelector('text=Stock received');
  const lineOf = () => page.locator('div.line:has-text("batch B1")').first();
  ok(norm(await lineOf().innerText()).includes('10'), 'level shows 10 after receiving');
  await btn('Remove stock').click(); ok(await btn('Confirm removal').isDisabled(), 'Confirm is disabled until a quantity is typed');
  await F('Qty to remove').fill('3'); await btn('Confirm removal').click(); await page.waitForSelector('text=Stock removed');
  await page.waitForFunction(() => /\b7\b/.test([...document.querySelectorAll('div.line')].find(d => d.innerText.includes('batch B1'))?.innerText ?? '')); ok(true, 'damaged write-off of 3 leaves 7');
  const calls = await page.evaluate(() => window.__db.calls.filter(c => c.rpc === 'remove_stock').map(c => c.args));
  ok(calls.length === 1 && calls[0].p_reason === 'damage' && calls[0].p_qty === '3' && calls[0].p_batch && calls[0].p_warehouse, 'request carries reason damage, qty 3, the batch and the warehouse');
  await btn('Remove stock').click(); await F('Qty to remove').fill('8'); await btn('Confirm removal').click(); await page.waitForSelector('text=Only 7 in stock');
  ok(true, 'removing more than is in stock shows the server message and nothing changes'); ok(norm(await lineOf().innerText()).includes('7'), 'level is still 7 after the refused removal');
  await page.locator('select:has(option:text("Count correction"))').selectOption('adjustment'); await F('Qty to remove').fill('2'); await btn('Confirm removal').click(); await page.waitForSelector('text=Stock removed');
  await page.waitForFunction(() => /\b5\b/.test([...document.querySelectorAll('div.line')].find(d => d.innerText.includes('batch B1'))?.innerText ?? '')); ok(true, 'count correction of 2 leaves 5');
  const calls2 = await page.evaluate(() => window.__db.calls.filter(c => c.rpc === 'remove_stock').map(c => c.args.p_reason)); ok(calls2.join() === 'damage,damage,adjustment', 'reasons sent: damage, damage (refused one), adjustment');
  await btn('Remove stock').click(); await btn('Cancel').click(); ok(await page.locator('text=Qty to remove').count() === 0, 'Cancel closes the panel');
  // ── stock movements report ──
  await nav('reports'); await kind('movements'); await page.locator('select:has(option:text("Linzy"))').selectOption({ label: 'Linzy' });
  await F('From').fill('2000-01-01'); await F('To').fill('2099-12-31'); await btn('Show history').click(); await page.waitForSelector('tr:has-text("Closing quantity")');
  ok((await page.locator('tbody tr').count()) === 5, 'history rows = opening + received + damaged + count correction + closing');
  const cq = await row('Closing quantity'); ok(cq.includes('10') && cq.includes('5'), 'closing row shows in 10, out 5, balance 5: ' + cq);
  const dm = await row('Damaged / expired'); ok(dm.includes('B1') && dm.includes('3') && dm.includes('7'), 'damaged row shows batch B1, out 3, balance 7: ' + dm);
  ok((await row('Count correction')).includes('5'), 'count correction row leaves balance 5');
  const csv4 = await csvOf('Export CSV'); ok(csv4.startsWith('Date,Type,Batch,In,Out,Balance') && csv4.includes('Closing quantity,,10,5,5'), 'movements CSV has numeric closing row');
  await btn('Print / PDF').click(); const sd4 = await page.evaluate(() => [...document.querySelectorAll('iframe')].pop()?.srcdoc ?? ''); ok(sd4.includes('Stock movements: S1 / Linzy') && sd4.includes('Printed by: a@b.com'), 'movements print has product title and printed-by');
  await F('From').fill('2000-01-01'); await F('To').fill('2000-12-31'); await btn('Show history').click(); await page.waitForSelector('text=No stock movement in this period.'); ok(true, 'empty period says no movement');
  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
