const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = [];
const ok = (c, m) => { if (c) { pass++; log.push('PASS ' + m); } else { fail++; log.push('FAIL ' + m); } };
(async () => {
  await new Promise(r => srv.listen(5199, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5199/'); await page.waitForSelector('text=Sign in');
  const F = l => page.locator(`div:has(> label:text-is("${l}")) > input`).first();
  const btn = t => page.locator('button', { hasText: t }).first();
  const db = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__db)));
  const nav = t => page.locator('nav button', { hasText: new RegExp('^' + t + '$') }).click();

  // 1 auth
  await page.fill('input[type=email]', 'a@b.com'); await page.fill('input[type=password]', 'wrong');
  await btn('Sign in').click(); ok(await page.locator('text=Invalid login credentials').count() === 1, 'wrong password shows error');
  await page.fill('input[type=password]', 'secret1'); await btn('Sign in').click();
  await page.waitForSelector('text=Set up your business'); ok(true, 'sign in -> business setup shown');
  await page.locator('input').first().fill('Acme Traders'); await btn('Create').click();
  await page.waitForSelector('nav'); ok((await db()).organizations[0].name === 'Acme Traders', 'organization created via rpc');

  // 2 product
  await nav('products'); await F('SKU').fill('W1'); await F('Name').fill('Widget'); await F('Sale price').fill('100'); await F('Tax %').fill('18');
  await btn('Add product').click(); await page.waitForSelector('text=Widget'); ok((await db()).products[0].sale_price === 100, 'product saved with numeric price');
  await F('SKU').fill('W1'); await F('Name').fill('Dup'); await btn('Add product').click();
  ok(await page.locator('text=duplicate key').count() === 1, 'duplicate SKU error surfaced');
  await F('SKU').fill('W2'); await F('Name').fill('Bad'); await F('Sale price').fill('1.23456'); await btn('Add product').click();
  ok(await page.locator('text=Too many decimals').count() === 1, 'invalid price rejected client-side');

  // 3 stock
  await nav('stock'); await page.locator('select').first().selectOption({ label: 'Widget' }); await F('Qty').fill('10'); await btn('Receive').click();
  await page.waitForSelector('text=Stock received'); ok((await db()).calls.some(c => c.rpc === 'receive_stock' && c.args.p_qty === '10'), 'receive_stock rpc called with qty 10');

  // 4 invoice
  await nav('invoice'); await page.locator('select').nth(1).selectOption({ label: 'Widget' });
  ok(await page.locator('label:text-is("Price") + input').inputValue() === '100.00', 'product price prefilled');
  await page.locator('label:text-is("Qty") + input').fill('8');
  ok(await page.locator('.big').first().innerText().then(t => t.includes('944.00')), 'grand total shows 944.00 live (8 x 100 + 18%)');
  await page.screenshot({ path: ROOT + '/invoice.png' });
  await page.locator('label:text-is("Qty") + input').fill('abc');
  ok(await page.locator('.err').first().innerText().then(t => t.includes('Invalid number')) && await btn('Issue').isDisabled(), 'bad qty shows error and disables Issue');
  await page.locator('label:text-is("Qty") + input').fill('8'); await btn('Issue').click(); await page.waitForSelector('text=Issued INV-00001');
  let s = await db(); const d = s.documents[0], l = s.document_lines[0];
  ok(d.grand_total === 944 && d.tax_total === 144 && d.status === 'issued', 'issued doc has correct totals/status');
  ok(l.product_id === s.products[0].id && l.warehouse_id === s.warehouses[0].id && l.line_total === 944, 'line linked to product + warehouse');
  await page.locator('input[placeholder="Quick add customer"]').fill('Ali Store'); await btn('Add').click(); await page.waitForSelector('option:text("Ali Store")', { state: 'attached' }); ok(true, 'quick-add customer');

  // 5 documents + print
  await nav('documents'); await page.waitForSelector('text=INV-00001');
  await page.evaluate(() => { window.open = u => { window.__u = u; return null; }; });
  await page.screenshot({ path: ROOT + '/documents.png' });
  await btn('Preview').click(); const html = await page.evaluate(async () => (await fetch(window.__u)).text());
  ok(html.includes('INV-00001') && html.includes('944.00') && html.includes('Acme Traders') && html.includes('size: A4'), 'default A4 preview contains number, total, business name');
  const lastFrame = () => page.evaluate(() => [...document.querySelectorAll('iframe')].pop()?.srcdoc ?? '');
  const waitFrame = txt => page.waitForFunction(t => ([...document.querySelectorAll('iframe')].pop()?.srcdoc ?? '').includes(t), txt, { timeout: 5000 }).catch(() => {});   // the print frame appears a moment after the click
  await page.locator('select').first().selectOption('roll:58'); await btn('Print').click();
  await waitFrame('size: 58mm auto'); ok((await lastFrame()).includes('size: 58mm auto'), 'paper picker: 58 mm roll prints at 58 mm');
  await page.locator('select').first().selectOption('roll:80'); await btn('Print').click(); await waitFrame('size: 80mm auto'); ok((await lastFrame()).includes('size: 80mm auto'), '80 mm roll');
  await page.locator('select').first().selectOption('custom'); await page.locator('label:has-text("Roll width") + input').fill('72'); await btn('Print').click();
  await waitFrame('size: 72mm auto'); ok((await lastFrame()).includes('size: 72mm auto') && (await lastFrame()).includes('944.00'), 'custom 72 mm roll width');
  await page.locator('label:has-text("Roll width") + input').fill('5'); await page.locator('text=whole millimetres').first().waitFor({ timeout: 5000 }).catch(() => {}); ok(await page.locator('text=whole millimetres').count() === 1, 'invalid custom width is rejected with a message');
  await page.locator('label:has-text("Roll width") + input').fill('72');
  ok(await page.evaluate(() => Object.entries(localStorage).some(([k, v]) => k.startsWith('if_paper_') && v === 'roll:72')), 'paper choice is remembered on this device');
  await page.locator('select').first().selectOption('a5'); await btn('Preview').click(); ok((await page.evaluate(async () => (await fetch(window.__u)).text())).includes('size: A5'), 'A5 sheet');
  await page.locator('select').first().selectOption('a4');

  // 6 cancel
  await btn('Cancel…').click(); await page.locator('label:has-text("Reason for cancelling") + input').fill('ab'); await btn('Confirm cancel').click();
  ok(await page.locator('text=at least 3 characters').count() === 1, 'short cancel reason rejected');
  await page.locator('label:has-text("Reason for cancelling") + input').fill('wrong customer'); await btn('Confirm cancel').click();
  await page.waitForSelector('text=cancelled'); ok((await db()).documents[0].cancel_reason === 'wrong customer', 'cancel sends reason');
  ok(await btn('Cancel…').count() === 0, 'cancelled doc no longer offers Cancel');

  // 7 payments: new invoice, part-pay
  await nav('invoice'); await page.locator('label:text-is("Description #1") + input').fill('Consulting');
  await page.locator('label:text-is("Price") + input').fill('200'); await btn('Issue').click(); await page.waitForSelector('text=Issued INV-00002');
  await nav('payments'); await page.waitForSelector('text=INV-00002'); ok(await page.locator('.big').first().innerText().then(t => t.includes('200.00')), 'receivable total 200.00');
  await btn('Receive payment').click(); ok(await F('Amount').inputValue() === '200.00', 'amount defaults to balance');
  await F('Amount').fill('300'); await btn('Confirm').click(); ok(await page.locator('text=more than the balance').count() === 1, 'overpayment blocked client-side');
  await F('Amount').fill('50'); await btn('Confirm').click(); await page.waitForSelector('text=150.00');
  const pay = (await db()).calls.find(c => c.rpc === 'record_payment'); ok(pay && pay.args.p_direction === 'in' && pay.args.p_client_uuid.length === 36, 'payment rpc has direction + idempotency key');
  ok((await db()).documents[1].status === 'partially_paid', 'doc becomes partially_paid');

  // 8 settings + signout
  await nav('settings'); await page.locator('label:text-is("Business name") + input').fill('Acme Pvt'); await page.locator('label:has-text("Address") + input').fill('Lahore');
  await btn('Save').click(); await page.waitForSelector('text=Saved'); s = await db(); ok(s.organizations[0].name === 'Acme Pvt' && s.branches[0].address === 'Lahore', 'settings saved');
  await page.locator('div:has(> label:has-text("Company default paper")) > select').selectOption('roll:58'); await btn('Save company default').click(); await page.waitForSelector('text=Company paper saved');
  ok((await db()).organizations[0].settings.default_paper === 'roll:58', 'company default paper saved via rpc');
  await btn('Sign out').click(); await page.waitForSelector('text=Sign in'); ok(true, 'sign out returns to login');

  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`);
  await page.screenshot({ path: ROOT + '/final.png' }); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
