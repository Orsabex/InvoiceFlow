// Stock write-off / count correction in a real browser (remove_stock against the fake backend).
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = []; const ok = (c, m) => { c ? pass++ : fail++; log.push((c ? 'PASS ' : 'FAIL ') + m); };
const norm = t => t.replace(/\s+/g, ' ');   // Intl uses a non-breaking space after "Rs"
(async () => {
  await new Promise(r => srv.listen(5197, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, acceptDownloads: true }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5197/'); await page.waitForSelector('text=Sign in');
  const F = l => page.locator(`div:has(> label:text-is("${l}")) > input`).first();
  const btn = t => page.locator('button', { hasText: t }).first();
  const nav = t => page.locator('nav button', { hasText: new RegExp('^' + t + '$') }).click();
  const kind = k => page.locator('select:has(option:text("Receivables ageing"))').selectOption(k);
  const row = async l => norm(await page.locator(`tr:has-text("${l}")`).first().innerText());
  const csvOf = async clickText => { const [dl] = await Promise.all([page.waitForEvent('download'), btn(clickText).click()]); return fs.readFileSync(await dl.path(), 'utf8'); };

  await page.fill('input[type=email]', 'a@b.com'); await page.fill('input[type=password]', 'secret1'); await btn('Sign in').click();
  await page.waitForSelector('text=Set up your business'); await page.locator('input').first().fill('Acme Pharma'); await btn('Create').click(); await page.waitForSelector('nav');

  const isoIn = n => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA');
  await nav('products'); await F('SKU').fill('W1'); await F('Name').fill('Widget'); await F('Sale price').fill('100'); await F('Purchase price').fill('60'); await F('Tax %').fill('18'); await btn('Add product').click(); await page.waitForSelector('text=Widget');
  await F('SKU').fill('M1'); await F('Name').fill('Med'); await F('Sale price').fill('50'); await page.locator('label:has-text("Track batches") input').check(); await page.locator('label:has-text("Has expiry") input').check(); await btn('Add product').click(); await page.waitForSelector('text=Med');
  await nav('stock'); await page.locator('select').first().selectOption({ label: 'Widget' }); await F('Qty').fill('10'); await btn('Receive').click(); await page.waitForSelector('text=Stock received');
  await page.locator('select').first().selectOption({ label: 'Med' }); await F('Qty').fill('4'); await F('Batch no').fill('M-SOON'); await F('Expiry').fill(isoIn(30)); await btn('Receive').click(); await page.waitForSelector('text=batch M-SOON');
  await nav('invoice'); await page.locator('select').nth(1).selectOption({ label: 'Widget' }); await page.locator('label:text-is("Qty") + input').fill('8'); await btn('Issue').click(); await page.waitForSelector('text=Issued INV-00001');
  await nav('home'); await page.waitForSelector('text=Customers still owe you');
  ok(norm(await page.locator('.line:has-text("Customers still owe you")').innerText()).includes('944.00') && (await page.locator('.line:has-text("Customers still owe you")').innerText()).includes('1 open invoice'), 'Home: customers owe Rs 944.00 on 1 open invoice');
  ok((await page.locator('text=Expiring in 60 days: 1').count()) === 1 && (await page.locator('.line:has-text("Expiring in 60 days")').innerText()).includes('M-SOON'), 'Home: the batch that expires in 30 days is listed');
  ok((await page.locator('text=Expired stock: 0').count()) === 1, 'Home: nothing is expired');
  await nav('reports'); await kind('profit'); await F('From').fill('2000-01-01'); await F('To').fill('2099-12-31'); await btn('Show profit').click(); await page.waitForSelector('tr:has-text("Total")');
  const w = await row('Widget'); ok(w.includes('800.00') && w.includes('480.00') && w.includes('320.00') && w.includes('40%'), 'Profit: Widget revenue 800 (no tax), cost 8 x 60 = 480, profit 320, margin 40%: ' + w);
  const tt = await row('Total'); ok(tt.includes('800.00') && tt.includes('320.00'), 'Profit: total row matches: ' + tt);
  const csv5 = await csvOf('Export CSV'); ok(csv5.startsWith('Product,Qty,Revenue,Cost,Profit,Margin') && csv5.includes('Total,,800.00,480.00,320.00,40'), 'Profit CSV has numeric rows');
  await btn('Print / PDF').click(); const sd5 = await page.evaluate(() => [...document.querySelectorAll('iframe')].pop()?.srcdoc ?? ''); ok(sd5.includes('Gross profit by product') && sd5.includes('Printed by: a@b.com'), 'Profit print has title and printed-by');
  await nav('documents'); await page.waitForSelector('text=INV-00001'); await btn('Return goods').click(); await page.locator('input[aria-label="Return qty line 1"]').fill('2'); await btn('Post return').click(); await page.waitForSelector('text=Return posted: SR-');
  await nav('reports'); await kind('profit'); await F('From').fill('2000-01-01'); await F('To').fill('2099-12-31'); await btn('Show profit').click(); await page.waitForSelector('tr:has-text("Total")');
  const w2 = await row('Widget'); ok(w2.includes('600.00') && w2.includes('360.00') && w2.includes('240.00'), 'Profit after returning 2: revenue 600, cost 360, profit 240: ' + w2);
  await F('From').fill('2000-01-01'); await F('To').fill('2000-12-31'); await btn('Show profit').click(); await page.waitForSelector('text=No sales in this period.'); ok(true, 'an empty period says no sales');
  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
