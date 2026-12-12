-- STATUS: written, NOT executed. Needs 0001-0008.
begin;
create extension if not exists pgtap;
alter table memberships disable trigger trg_limit_users;
alter table warehouses disable trigger trg_limit_warehouses;
alter table devices disable trigger trg_limit_devices;
select plan(7);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null),
                               ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000cccc','cashier',null);
select app.seed_accounts('00000000-0000-0000-0000-0000000000a1');
insert into warehouses (id,org_id,name) values ('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000a1','W');
insert into products (id,org_id,sku,name) values ('00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000000a1','P','Plain');
insert into stock_movements (org_id,warehouse_id,product_id,qty_delta,reason) values
  ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03',10,'opening');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select is(public.register_device('00000000-0000-0000-0000-0000000000a1','phone 1'), 'D1', 'first device gets code D1');

select is((public.sync_offline_document('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000e0001','D1',
  '{"doc_no":"INV-D1-00001","issue_date":"2026-11-25","currency":"PKR","subtotal":"200.00","discount_total":"0.00","tax_total":"0.00","grand_total":"200.00",
    "lines":[{"product_id":"00000000-0000-0000-0000-00000000aa03","description":"Plain","qty":"2","unit_price":"100.00","line_total":"200.00","warehouse_id":"00000000-0000-0000-0000-00000000aa01"}]}'::jsonb))->>'status',
  'issued', 'offline invoice syncs and issues with its device number');
reset role;
select is((select qty from stock_levels where product_id='00000000-0000-0000-0000-00000000aa03'), 8::numeric, 'stock reduced once');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select is((public.sync_offline_document('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000e0001','D1',
  '{"doc_no":"INV-D1-00001","issue_date":"2026-11-25","subtotal":"200.00","grand_total":"200.00","lines":[]}'::jsonb))->>'status',
  'duplicate', 'replay of the same client_uuid is a no-op');
select throws_like($$select public.sync_offline_document('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000e0002','D1',
  '{"doc_no":"INV-D9-00001","issue_date":"2026-11-25","subtotal":"1.00","grand_total":"1.00","lines":[]}'::jsonb)$$, '%does not belong%', 'number must belong to the device');
select is((public.sync_offline_document('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000e0003','D1',
  '{"doc_no":"INV-D1-00002","issue_date":"2026-11-25","currency":"PKR","subtotal":"10000.00","discount_total":"0.00","tax_total":"0.00","grand_total":"10000.00",
    "lines":[{"product_id":"00000000-0000-0000-0000-00000000aa03","description":"Plain","qty":"100","unit_price":"100.00","line_total":"10000.00","warehouse_id":"00000000-0000-0000-0000-00000000aa01"}]}'::jsonb))->>'status',
  'conflict', 'oversold offline invoice becomes a conflict, not a silent failure');
reset role;
select is((select count(*)::int from sync_conflicts d join documents x on x.id = d.doc_id where x.status = 'draft' and x.doc_no = 'INV-D1-00002') + (select qty::int from stock_levels where product_id='00000000-0000-0000-0000-00000000aa03'),
  9, 'conflict kept as numbered draft (1) and stock untouched (8)');
select * from finish();
rollback;
