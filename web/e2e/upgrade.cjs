// Manual-payment upgrade: customer creates an order (server-priced), pays outside the app, submits the reference; admin confirms; plan changes.
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright'); const ROOT = process.env.E2E_DIR;
const http = require('http'), fs = require('fs'), path = require('path');
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); } }); });
let pass = 0, fail = 0; const log = []; const ok = (c, m) => { c ? pass++ : fail++; log.push((c ? 'PASS ' : 'FAIL ') + m); };
(async () => {
  await new Promise(r => srv.listen(5195, r));
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 } }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:5195/'); await page.waitForSelector('text=Sign in');
  const btn = t => page.locator('button', { hasText: t }).first();
  const db = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__db)));
  const nav = t => page.locator('nav button', { hasText: new RegExp('^' + t + '$') }).click();

  await page.fill('input[type=email]', 'a@b.com'); await page.fill('input[type=password]', 'secret1'); await btn('Sign in').click();
  await page.waitForSelector('text=Set up your business'); await page.locator('input').first().fill('Acme Distributors'); await btn('Create').click(); await page.waitForSelector('nav');
  await nav('settings'); await page.waitForSelector('text=Upgrade to Plus');
  ok(await page.locator('button:has-text("Upgrade to Free")').count() === 0 && await page.locator('button:has-text("Upgrade to Ultra")').count() === 0, 'upgrade offered only for paid public plans');

  await btn('Upgrade to Plus').click(); await page.locator('select:has(option:text-matches("Annual"))').selectOption('annual'); await btn('Create order').click();
  await page.waitForSelector('text=waiting for your payment'); let s = await db(); const o = s.plan_orders[0];
  ok(o.amount_minor === 1499000 && o.period === 'annual' && o.plan_code === 'plus', 'order amount is computed from the plan on the server (annual PKR 14,990)');
  ok(await page.locator('text=PKR 14,990').count() >= 1 && await page.locator('text=bank transfer, JazzCash or Easypaisa').count() === 1, 'order shows the amount and the payment instructions');
  await btn('Submit payment reference').click(); ok(await page.locator('text=at least 4 characters').count() === 1, 'a real payment reference is required');
  await page.locator('label:text-is("Payment reference / transaction ID") + input').fill('JC-778899'); await btn('Submit payment reference').click();
  await page.waitForSelector('text=waiting for confirmation'); ok((await db()).plan_orders[0].reference === 'JC-778899', 'reference submitted, order waits for confirmation');

  await page.evaluate(() => { window.__db.is_admin = true; localStorage.setItem('fake_db', JSON.stringify(window.__db)); }); await page.reload(); await page.waitForSelector('nav');
  await nav('admin'); await page.waitForSelector('text=Payments to confirm'); await page.waitForSelector('text=reference: JC-778899'); ok(true, 'admin sees the payment with its reference');
  await btn('Confirm payment').click(); ok(await page.locator('text=A reason is required').count() === 1, 'confirming needs a reason');
  await page.locator('label:has-text("Reason (kept in the audit log)") + input').first().fill('matched bank statement'); await btn('Confirm payment').click();
  await page.waitForSelector('text=Payment confirmed, plan activated'); s = await db(); ok(s.subs[s.organizations[0].id].plan === 'plus' && s.plan_orders[0].status === 'paid', 'confirmed: subscription is now Plus, order paid');
  await page.waitForSelector('text=confirm_payment · matched bank statement'); ok(true, 'confirmation is in the audit log');

  await nav('settings'); await page.waitForSelector('text=Plus · invoices this month'); ok(true, 'customer now sees the Plus plan');
  ok(await page.locator('button:has-text("Renew Plus")').count() === 1 && await page.locator('button:has-text("Upgrade to Premium")').count() === 1 && await page.locator('button:has-text("Upgrade to Plus")').count() === 0, 'after upgrading: renew own plan, offer higher plans only');
  ok(errs.length === 0, 'no console/page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(log.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(async e => { console.log(log.join('\n')); console.log('\nCRASH:', e.message.split('\n').slice(0, 6).join('\n')); srv.close(); process.exit(2); });
