-- STATUS: written, NOT executed. Needs 0001-0006.
begin;
create extension if not exists pgtap;
alter table memberships disable trigger trg_limit_users;
alter table warehouses disable trigger trg_limit_warehouses;
alter table devices disable trigger trg_limit_devices;
select plan(9);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null),
                               ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000cccc','cashier',null);
select app.seed_accounts('00000000-0000-0000-0000-0000000000a1');
insert into warehouses (id,org_id,name) values ('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000a1','W');
insert into parties (id,org_id,name) values ('00000000-0000-0000-0000-00000000aa02','00000000-0000-0000-0000-0000000000a1','C');
insert into products (id,org_id,sku,name) values ('00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000000a1','P','Plain item');
insert into stock_movements (org_id,warehouse_id,product_id,qty_delta,reason) values
  ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03',10,'opening');
insert into documents (id,org_id,doc_type,party_id,subtotal,grand_total) values
  ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1','sales_invoice','00000000-0000-0000-0000-00000000aa02',300,300),
  ('00000000-0000-0000-0000-0000000d0002','00000000-0000-0000-0000-0000000000a1','sales_invoice','00000000-0000-0000-0000-00000000aa02',200,200);
insert into document_lines (doc_id,org_id,line_no,product_id,description,qty,unit_price,line_total,warehouse_id) values
  ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1',1,'00000000-0000-0000-0000-00000000aa03','x',3,100,300,'00000000-0000-0000-0000-00000000aa01'),
  ('00000000-0000-0000-0000-0000000d0002','00000000-0000-0000-0000-0000000000a1',1,'00000000-0000-0000-0000-00000000aa03','x',2,100,200,'00000000-0000-0000-0000-00000000aa01');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select public.issue_document('00000000-0000-0000-0000-0000000d0001');
select public.issue_document('00000000-0000-0000-0000-0000000d0002');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000cccc","role":"authenticated"}', true);
select throws_like($$select public.cancel_document('00000000-0000-0000-0000-0000000d0001','customer changed mind')$$, '%Not allowed%', 'cashier cannot cancel');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select throws_like($$select public.cancel_document('00000000-0000-0000-0000-0000000d0001','')$$, '%reason is required%', 'reason is mandatory');
select lives_ok($$select public.cancel_document('00000000-0000-0000-0000-0000000d0001','customer changed mind')$$, 'owner can cancel with reason');
reset role;
select is((select qty from stock_levels where product_id='00000000-0000-0000-0000-00000000aa03'), 8::numeric, 'stock restored for cancelled doc only (10-3-2+3)');
select is((select status||':'||cancel_reason from documents where id='00000000-0000-0000-0000-0000000d0001'), 'cancelled:customer changed mind', 'status and reason stored');
select is((select coalesce(sum(debit)-sum(credit),0) from journal_lines jl join journal_entries je on je.id=jl.entry_id where je.doc_id='00000000-0000-0000-0000-0000000d0001'), 0::numeric, 'ledger effect of cancelled doc nets to zero');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select throws_like($$select public.cancel_document('00000000-0000-0000-0000-0000000d0001','again please')$$, 'Only unpaid%', 'cannot cancel twice');
select throws_like($$select public.record_payment('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa02','cash',300,'in',
  '[{"doc_id":"00000000-0000-0000-0000-0000000d0001","amount":300}]')$$, 'Cannot allocate%', 'cannot pay a cancelled document');
select public.record_payment('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa02','cash',50,'in',
  '[{"doc_id":"00000000-0000-0000-0000-0000000d0002","amount":50}]');
select throws_like($$select public.cancel_document('00000000-0000-0000-0000-0000000d0002','too late')$$, 'Only unpaid%', 'part-paid document cannot be cancelled');
select * from finish();
rollback;
