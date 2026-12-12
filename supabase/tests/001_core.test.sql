-- Run with:  supabase test db      (pgTAP; needs migrations 0001 + 0002 applied)
-- STATUS: written, NOT executed yet (no Postgres in authoring env).
begin;
create extension if not exists pgtap;
select plan(15);

-- ── Fixtures (as superuser, RLS bypassed) ──
insert into organizations (id, name) values
  ('00000000-0000-0000-0000-0000000000a1','Org A'), ('00000000-0000-0000-0000-0000000000b1','Org B');
insert into memberships (org_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner'),
  ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000bbbb','owner');
select app.seed_accounts('00000000-0000-0000-0000-0000000000a1');
insert into warehouses (id, org_id, name) values ('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000a1','Main');
insert into parties (id, org_id, name) values ('00000000-0000-0000-0000-00000000aa02','00000000-0000-0000-0000-0000000000a1','Cust 1');
insert into products (id, org_id, sku, name, track_batches, track_expiry)
  values ('00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000000a1','MED1','Medicine 1', true, true);
insert into batches (id, org_id, product_id, batch_no, expiry_date) values
  ('00000000-0000-0000-0000-0000000b0001','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa03','B-EXPIRED', current_date - 10),
  ('00000000-0000-0000-0000-0000000b0002','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa03','B-SOON',    current_date + 30),
  ('00000000-0000-0000-0000-0000000b0003','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa03','B-LATE',    current_date + 200);
insert into stock_movements (org_id, warehouse_id, product_id, batch_id, qty_delta, reason) values
  ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000b0001',100,'opening'),
  ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000b0002',5,'opening'),
  ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000b0003',50,'opening');

-- Invoice 1: 8 units @100 + 18% tax = 944  (no batch chosen => FEFO)
insert into documents (id, org_id, doc_type, party_id, subtotal, tax_total, grand_total) values
  ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1','sales_invoice','00000000-0000-0000-0000-00000000aa02',800,144,944);
insert into document_lines (doc_id, org_id, line_no, product_id, description, qty, unit_price, tax_rate, tax_amt, line_total, warehouse_id) values
  ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1',1,'00000000-0000-0000-0000-00000000aa03','Medicine 1',8,100,18,144,944,'00000000-0000-0000-0000-00000000aa01');
-- Invoice 2: explicitly picks EXPIRED batch
insert into documents (id, org_id, doc_type, party_id, subtotal, grand_total) values
  ('00000000-0000-0000-0000-0000000d0002','00000000-0000-0000-0000-0000000000a1','sales_invoice','00000000-0000-0000-0000-00000000aa02',100,100);
insert into document_lines (doc_id, org_id, line_no, product_id, description, qty, unit_price, line_total, warehouse_id, batch_id) values
  ('00000000-0000-0000-0000-0000000d0002','00000000-0000-0000-0000-0000000000a1',1,'00000000-0000-0000-0000-00000000aa03','Medicine 1',1,100,100,'00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000b0001');
-- Invoice 3: more than available non-expired stock
insert into documents (id, org_id, doc_type, party_id, subtotal, grand_total) values
  ('00000000-0000-0000-0000-0000000d0003','00000000-0000-0000-0000-0000000000a1','sales_invoice','00000000-0000-0000-0000-00000000aa02',100000,100000);
insert into document_lines (doc_id, org_id, line_no, product_id, description, qty, unit_price, line_total, warehouse_id) values
  ('00000000-0000-0000-0000-0000000d0003','00000000-0000-0000-0000-0000000000a1',1,'00000000-0000-0000-0000-00000000aa03','Medicine 1',1000,100,100000,'00000000-0000-0000-0000-00000000aa01');

-- ── Act as Org A owner ──
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);

select lives_ok($$select public.issue_document('00000000-0000-0000-0000-0000000d0001')$$, 'invoice 1 issues');
reset role;

select is((select qty from stock_levels where batch_id='00000000-0000-0000-0000-0000000b0002'), 0::numeric, 'FEFO: earliest non-expired batch drained first');
select is((select qty from stock_levels where batch_id='00000000-0000-0000-0000-0000000b0003'), 47::numeric, 'FEFO: remainder taken from next batch');
select is((select qty from stock_levels where batch_id='00000000-0000-0000-0000-0000000b0001'), 100::numeric, 'expired batch untouched by FEFO');
select is((select status from documents where id='00000000-0000-0000-0000-0000000d0001'), 'issued', 'status becomes issued');
select is((select left(doc_no,4) from documents where id='00000000-0000-0000-0000-0000000d0001'), 'INV-', 'document number assigned');
select is((select sum(debit) - sum(credit) from journal_lines where org_id='00000000-0000-0000-0000-0000000000a1'), 0::numeric, 'ledger balanced (debits = credits)');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select throws_like($$select public.issue_document('00000000-0000-0000-0000-0000000d0002')$$, '%expired%', 'expired batch cannot be sold');
select throws_like($$select public.issue_document('00000000-0000-0000-0000-0000000d0003')$$, 'Insufficient%', 'cannot oversell stock');
select throws_like($$insert into stock_movements (org_id,warehouse_id,product_id,qty_delta,reason) values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03',1,'adjustment')$$,
  '%row-level security%', 'client cannot write stock_movements directly');

-- idempotent payments
select public.record_payment('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa02','cash',500,'in','[]','00000000-0000-0000-0000-0000000e0001');
select public.record_payment('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa02','cash',500,'in','[]','00000000-0000-0000-0000-0000000e0001');
select public.record_payment('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa02','cash',944,'in',
  '[{"doc_id":"00000000-0000-0000-0000-0000000d0001","amount":944}]','00000000-0000-0000-0000-0000000e0002');
select throws_like($$select public.record_payment('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa02','cash',10,'in',
  '[{"doc_id":"00000000-0000-0000-0000-0000000d0001","amount":10}]')$$, '%exceeds%', 'over-allocation rejected');
reset role;

select is((select count(*)::int from payments where client_uuid='00000000-0000-0000-0000-0000000e0001'), 1, 'duplicate client_uuid does not double-post');
select is((select status from documents where id='00000000-0000-0000-0000-0000000d0001'), 'paid', 'full allocation marks invoice paid');

-- immutability (superuser still blocked by trigger)
select throws_like($$update documents set grand_total = 1 where id='00000000-0000-0000-0000-0000000d0001'$$, 'Issued document%', 'issued document total is immutable');

-- tenant isolation: Org B user sees nothing of Org A
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000bbbb","role":"authenticated"}', true);
select is((select count(*)::int from documents), 0, 'RLS: Org B cannot see Org A documents');
reset role;

select * from finish();
rollback;
