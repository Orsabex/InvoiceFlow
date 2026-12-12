-- STATUS: written, NOT executed. Needs 0001-0011.
begin;
create extension if not exists pgtap;
select plan(7);
update plans set limits = '{"invoices_per_month":2,"users":1,"warehouses":1,"devices":1}', features = '{"batch_tracking":false}' where code = 'free';
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null);
select app.seed_accounts('00000000-0000-0000-0000-0000000000a1');
insert into warehouses (org_id,name) values ('00000000-0000-0000-0000-0000000000a1','W1');
insert into documents (id,org_id,doc_type,subtotal,grand_total) values
  ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1','sales_invoice',100,100),
  ('00000000-0000-0000-0000-0000000d0002','00000000-0000-0000-0000-0000000000a1','sales_invoice',100,100),
  ('00000000-0000-0000-0000-0000000d0003','00000000-0000-0000-0000-0000000000a1','sales_invoice',100,100);
insert into document_lines (doc_id,org_id,line_no,description,qty,unit_price,line_total)
  select id, org_id, 1, 'Service', 1, 100, 100 from documents where org_id = '00000000-0000-0000-0000-0000000000a1';

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select public.issue_document('00000000-0000-0000-0000-0000000d0001');
select public.issue_document('00000000-0000-0000-0000-0000000d0002');
select throws_like($$select public.issue_document('00000000-0000-0000-0000-0000000d0003')$$, 'Plan limit reached%', 'online issuing stops at the plan limit (enforced in the database)');
select throws_like($$insert into warehouses (org_id,name) values ('00000000-0000-0000-0000-0000000000a1','W2')$$, 'Plan limit reached%', 'warehouse limit enforced');
select throws_like($$insert into products (org_id,sku,name,track_batches) values ('00000000-0000-0000-0000-0000000000a1','B','Batchy',true)$$, '%not included in your plan%', 'feature flag enforced');
select public.register_device('00000000-0000-0000-0000-0000000000a1','phone');
select is((public.sync_offline_document('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000e0001','D1',
  '{"doc_no":"INV-D1-00001","issue_date":"2026-11-25","currency":"PKR","subtotal":"100.00","discount_total":"0.00","tax_total":"0.00","grand_total":"100.00",
    "lines":[{"description":"Service","qty":"1","unit_price":"100.00","line_total":"100.00"}]}'::jsonb))->>'status',
  'issued', 'an offline invoice already handed to a customer is accepted even over the limit');
select is((select (public.get_entitlements('00000000-0000-0000-0000-0000000000a1'))->'usage'->>'invoices'), '3', 'usage counts all 3 issued invoices (2 online + 1 offline overage)');
reset role;
select is((select fields->>'over_plan_limit' from documents where doc_no = 'INV-D1-00001'), 'true', 'the overage invoice is flagged over_plan_limit');
select * from finish();
rollback;
