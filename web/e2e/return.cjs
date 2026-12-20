// Stock write-off / count correction in a real browser (remove_stock against the fake backend).
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = []; const ok = (c, m) => { c ? pass++ : fail++; log.push((c ? 'PASS ' : 'FAIL ') + m); };
const norm = t => t.replace(/\s+/g, ' ');   // Intl uses a non-breaking space after "Rs"
(async () => {
  await new Promise(r => srv.listen(5196, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, acceptDownloads: true }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5196/'); await page.waitForSelector('text=Sign in');
  const F = l => page.locator(`div:has(> label:text-is("${l}")) > input`).first();
  const btn = t => page.locator('button', { hasText: t }).first();
  const nav = t => page.locator('nav button', { hasText: new RegExp('^' + t + '$') }).click();
  const kind = k => page.locator('select:has(option:text("Receivables ageing"))').selectOption(k);
  const row = async l => norm(await page.locator(`tr:has-text("${l}")`).first().innerText());
  const csvOf = async clickText => { const [dl] = await Promise.all([page.waitForEvent('download'), btn(clickText).click()]); return fs.readFileSync(await dl.path(), 'utf8'); };

  await page.fill('input[type=email]', 'a@b.com'); await page.fill('input[type=password]', 'secret1'); await btn('Sign in').click();
  await page.waitForSelector('text=Set up your business'); await page.locator('input').first().fill('Acme Pharma'); await btn('Create').click(); await page.waitForSelector('nav');

  await nav('products'); await F('SKU').fill('W1'); await F('Name').fill('Widget'); await F('Sale price').fill('100'); await F('Tax %').fill('18'); await btn('Add product').click(); await page.waitForSelector('text=Widget');
  await nav('stock'); await page.locator('select').first().selectOption({ label: 'Widget' }); await F('Qty').fill('10'); await btn('Receive').click(); await page.waitForSelector('text=Stock received');
  await nav('invoice'); await page.locator('select').nth(1).selectOption({ label: 'Widget' }); await page.locator('label:text-is("Qty") + input').fill('8'); await btn('Issue').click(); await page.waitForSelector('text=Issued INV-00001');
  await nav('documents'); await page.waitForSelector('text=INV-00001');
  ok((await page.locator('button:has-text("Return goods")').count()) === 1, 'an issued sales invoice offers Return goods');
  await btn('Return goods').click(); await page.waitForSelector('text=sold 8'); ok(true, 'the lines show what was sold');
  await btn('Post return').click(); await page.waitForSelector('text=Type the quantity to return on at least one line.'); ok(true, 'posting with no quantity is refused');
  await page.locator('input[aria-label="Return qty line 1"]').fill('9'); await btn('Post return').click(); await page.waitForSelector('text=Cannot return more than was sold (8)'); ok(true, 'more than sold is refused on the phone');
  ok((await page.evaluate(() => window.__db.calls.filter(c => c.rpc === 'create_sales_return').length)) === 0, 'nothing was sent for the refused quantities');
  await page.locator('input[aria-label="Return qty line 1"]').fill('3'); await btn('Post return').click(); await page.waitForSelector('text=Return posted: SR-');
  const s = await page.evaluate(() => ({ calls: window.__db.calls.filter(c => c.rpc === 'create_sales_return').map(c => c.args.p_items), ret: window.__db.documents.filter(d => d.doc_type === 'sales_return').map(d => [d.status, d.grand_total, !!d.related_doc_id]), mv: window.__db.stock_movements.filter(m => m.reason === 'return_in').map(m => m.qty_delta) }));
  ok(s.calls.length === 1 && s.calls[0].length === 1 && s.calls[0][0].qty === '3' && !!s.calls[0][0].line_id, 'request carries the line id and quantity 3');
  ok(JSON.stringify(s.ret) === '[["issued",354,true]]', 'return issued, linked to the invoice, worth 3 x 100 + 18% = 354: ' + JSON.stringify(s.ret)); ok(s.mv.join() === '3', 'stock came back: one return_in movement of 3');
  ok((await page.locator('text=sales return').count()) >= 1, 'the return shows in the document list');
  await btn('Return goods').click(); await page.locator('input[aria-label="Return qty line 1"]').fill('6'); await btn('Post return').click(); await page.waitForSelector('text=already returned 3'); ok(true, 'returning more than sold minus earlier returns is refused by the server');
  ok((await page.evaluate(() => window.__db.documents.filter(d => d.doc_type === 'sales_return').length)) === 1, 'the refused return created no document');
  await page.locator('input[aria-label="Return qty line 1"]').fill('5'); await btn('Post return').click(); await page.waitForSelector('text=Return posted: SR-'); ok(true, 'the remaining 5 can still be returned');
  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
