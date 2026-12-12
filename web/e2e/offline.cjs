// Offline scenario in real Chromium: network is cut, invoices are issued + printed locally, then synced on reconnect.
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = []; const ok = (c, m) => { c ? pass++ : fail++; log.push((c ? 'PASS ' : 'FAIL ') + m); };
const iso = d => new Date(Date.now() + d * 864e5).toLocaleDateString('en-CA');
(async () => {
  await new Promise(r => srv.listen(5198, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 } }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5198/'); await page.waitForSelector('text=Sign in');
  const F = l => page.locator(`div:has(> label:text-is("${l}")) > input`).first();
  const btn = t => page.locator('button', { hasText: t }).first();
  const db = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__db)));
  const nav = t => page.locator('nav button', { hasText: new RegExp('^' + t + '$') }).click();
  const bar = () => page.locator('[role=status]');
  const html = async () => { await page.evaluate(() => { window.open = u => { window.__u = u; return null; }; }); await btn('Preview / share PDF').click(); return page.evaluate(async () => (await fetch(window.__u)).text()); };

  // setup online: org, batch+expiry product, two batches
  await page.fill('input[type=email]', 'a@b.com'); await page.fill('input[type=password]', 'secret1'); await btn('Sign in').click();
  await page.waitForSelector('text=Set up your business'); await page.locator('input').first().fill('Pharma Dist'); await btn('Create').click(); await page.waitForSelector('nav');
  await nav('products'); await F('SKU').fill('SID'); await F('Name').fill('Sidocam 20mg'); await F('Sale price').fill('100');
  await page.locator('label:has-text("Track batches") input').check(); await page.locator('label:has-text("Has expiry") input').check(); await btn('Add product').click(); await page.waitForSelector('text=Sidocam 20mg');
  await nav('stock');
  for (const [no, exp, q] of [['B-LATE', iso(200), '50'], ['B-SOON', iso(30), '5']]) {
    await page.locator('select').first().selectOption({ label: 'Sidocam 20mg' }); await F('Qty').fill(q); await F('Batch no').fill(no); await F('Expiry').fill(exp);
    await btn('Receive').click(); await page.waitForSelector('text=Stock received'); await page.waitForTimeout(50);
  }
  await nav('invoice'); await page.waitForSelector('option:text("Sidocam 20mg")', { state: 'attached' });
  await page.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('if_cache_') && JSON.parse(localStorage[k]).deviceCode));
  ok(true, 'online: cache filled and device code registered (D1)');

  // go offline
  await ctx.setOffline(true); await page.waitForSelector('[role=status]:has-text("Offline")'); ok(true, 'offline banner appears');
  await page.locator('select:has(option:text("Custom item / service"))').selectOption({ label: 'Sidocam 20mg' }); await page.locator('label:text-is("Qty") + input').fill('8');
  await btn('Issue').click(); await page.waitForSelector('text=Issued offline INV-D1-00001'); ok(true, 'offline invoice issued with final device number INV-D1-00001');
  ok(await bar().innerText().then(t => t.includes('1 invoice waiting')), 'sync bar shows 1 waiting'); await page.screenshot({ path: ROOT + '/offline.png' });
  const [dl] = await Promise.all([page.waitForEvent('download'), btn('Save backup').click()]);
  const bk = JSON.parse(fs.readFileSync(await dl.path(), 'utf8')); ok(bk.count === 1 && JSON.stringify(bk).includes('INV-D1-00001'), 'Save backup downloads a JSON copy of the unsynced invoice');
  await page.locator('div:has(> label:text-is("Paper")) > select').selectOption('roll:58');
  const h = await html(); ok(h.includes('INV-D1-00001') && h.includes('Batch B-SOON') && h.includes('Batch B-LATE') && h.includes('800.00') && h.includes('size: 58mm auto'), 'offline print has number, FEFO batches (5 SOON + 3 LATE), total, on the chosen 58 mm roll');
  ok((await db()).documents.length === 0, 'server untouched while offline');

  await page.locator('select:has(option:text("Custom item / service"))').selectOption({ label: 'Sidocam 20mg' }); await page.locator('label:text-is("Qty") + input').fill('47');
  await btn('Issue').click(); await page.waitForSelector('text=Issued offline INV-D1-00002'); ok(true, 'second offline invoice numbered INV-D1-00002');
  await page.locator('select:has(option:text("Custom item / service"))').selectOption({ label: 'Sidocam 20mg' }); await page.locator('label:text-is("Qty") + input').fill('1');
  await btn('Issue').click(); await page.waitForSelector('text=Not enough non-expired stock'); ok(true, 'local stock exhausted -> third offline sale refused (no oversell)');

  // reconnect -> auto sync
  await ctx.setOffline(false); await page.waitForFunction(() => window.__db.documents.length === 2, null, { timeout: 15000 });
  let s = await db(); ok(s.documents.every(d => d.status === 'issued') && s.documents[0].doc_no === 'INV-D1-00001', 'reconnect: both invoices synced and issued with the printed numbers');
  ok(s.document_lines.filter(l => l.batch_id).length === 3, 'batch lines preserved (SOON, LATE, LATE)');
  await page.waitForFunction(() => !document.querySelector('[role=status]')); ok(true, 'sync bar clears when nothing is pending');
  ok(s.calls.filter(c => c.rpc === 'sync_offline_document').length === 2, 'each invoice sent exactly once (no duplicates)');

  // conflict: stock disappears on the server while this phone is offline
  await nav('stock'); await page.locator('select').first().selectOption({ label: 'Sidocam 20mg' }); await F('Qty').fill('10'); await F('Batch no').fill('B-LATE'); await F('Expiry').fill(iso(200));
  await btn('Receive').click(); await page.waitForSelector('text=Stock received'); await nav('invoice'); await page.waitForSelector('option:text("Sidocam 20mg")', { state: 'attached' }); await page.waitForTimeout(300);
  await ctx.setOffline(true); await page.evaluate(() => window.__db.stock_levels.forEach(r => { r.qty = 0; }));
  await page.locator('select:has(option:text("Custom item / service"))').selectOption({ label: 'Sidocam 20mg' }); await page.locator('label:text-is("Qty") + input').fill('3');
  await btn('Issue').click(); await page.waitForSelector('text=Issued offline INV-D1-00003'); await ctx.setOffline(false);
  await page.waitForSelector('[role=status] .err', { timeout: 15000 }); s = await db();
  ok(s.sync_conflicts.length === 1 && s.documents.find(d => d.doc_no === 'INV-D1-00003').status === 'draft', 'server stock gone: invoice kept as numbered DRAFT + conflict row (not dropped)');
  ok(await bar().innerText().then(t => t.includes('INV-D1-00003') && t.includes('Insufficient stock')), 'owner sees "Needs review" with the invoice number and reason');
  ok(s.stock_levels.every(r => r.qty >= 0), 'stock never went negative');

  // cold start with NO network: app shell from service worker, business + catalogue from local cache
  await page.evaluate(() => { window.__db.stock_levels.forEach(r => { r.qty = 20; }); localStorage.setItem('fake_db', JSON.stringify(window.__db)); }); // server restocked while we were away
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true)); await page.reload(); await page.waitForSelector('nav'); await page.waitForTimeout(500);
  await ctx.setOffline(true); await page.reload(); await page.waitForSelector('nav', { timeout: 10000 });
  ok(await page.locator('text=Set up your business').count() === 0, 'offline cold start: signed-in app opens (no "set up your business" screen)');
  await page.waitForSelector('option:text("Sidocam 20mg")', { state: 'attached' }); ok(true, 'offline cold start: product catalogue loaded from local cache');
  await page.locator('select:has(option:text("Custom item / service"))').selectOption({ label: 'Sidocam 20mg' }); await page.locator('label:text-is("Qty") + input').fill('2');
  await btn('Issue').click(); await page.waitForSelector('text=Issued offline INV-D1-00004'); ok(true, 'offline cold start: invoice issued, numbering continues (INV-D1-00004)');
  ok(await page.locator('[role=status]').innerText().then(t => t.includes('Offline')), 'sync bar shows offline after cold start');

  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
