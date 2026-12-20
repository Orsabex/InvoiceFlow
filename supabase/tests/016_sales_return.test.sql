-- create_sales_return (0021): the return goes back to the batches the invoice took stock from, never more than was sold.
begin;
create extension if not exists pgtap;
select plan(12);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A'),('00000000-0000-0000-0000-0000000000b1','B');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null),
                               ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000bbbb','owner',null);
select app.seed_accounts('00000000-0000-0000-0000-0000000000a1');
insert into warehouses (id,org_id,name) values ('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000a1','Main');
insert into parties (id,org_id,name) values ('00000000-0000-0000-0000-00000000aa02','00000000-0000-0000-0000-0000000000a1','Cust 1');
insert into products (id,org_id,sku,name,track_batches,track_expiry) values ('00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000000a1','MED1','Medicine 1',true,true);
insert into batches (id,org_id,product_id,batch_no,expiry_date) values
 ('00000000-0000-0000-0000-0000000b0002','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa03','B-SOON',current_date + 30),
 ('00000000-0000-0000-0000-0000000b0003','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa03','B-LATE',current_date + 200);
insert into stock_movements (org_id,warehouse_id,product_id,batch_id,qty_delta,reason) values
 ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000b0002',5,'opening'),
 ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000b0003',50,'opening');
insert into documents (id,org_id,doc_type,party_id,subtotal,tax_total,grand_total) values
 ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1','sales_invoice','00000000-0000-0000-0000-00000000aa02',800,144,944);
insert into document_lines (id,doc_id,org_id,line_no,product_id,description,qty,unit_price,tax_rate,tax_amt,line_total,warehouse_id) values
 ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1',1,'00000000-0000-0000-0000-00000000aa03','Medicine 1',8,100,18,144,944,'00000000-0000-0000-0000-00000000aa01');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);

select lives_ok($$select public.issue_document('00000000-0000-0000-0000-0000000d0001')$$, 'issue the invoice: FEFO takes 5 from B-SOON and 3 from B-LATE');
select is((select qty from stock_levels where batch_id = '00000000-0000-0000-0000-0000000b0002'), 0::numeric, 'B-SOON is empty after the sale');
select lives_ok($$select public.create_sales_return('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000d0001','[{"line_id":"00000000-0000-0000-0000-00000000e001","qty":6}]'::jsonb)$$, 'create a return of 6 units');
select is((select count(*)::int from document_lines where doc_id = (select id from documents where related_doc_id = '00000000-0000-0000-0000-0000000d0001' and doc_type = 'sales_return')), 2, 'the return is split over the two batches');
select is((select sum(qty_base) from document_lines where doc_id = (select id from documents where related_doc_id = '00000000-0000-0000-0000-0000000d0001' and doc_type = 'sales_return')), 6::numeric, 'six units in total');
select is((select grand_total from documents where related_doc_id = '00000000-0000-0000-0000-0000000d0001' and doc_type = 'sales_return'), 708::numeric, 'return value is 6 x 100 plus 18% tax = 708');
select lives_ok($$select public.issue_document((select id from documents where related_doc_id = '00000000-0000-0000-0000-0000000d0001' and doc_type = 'sales_return'))$$, 'issue the return');
select is((select qty from stock_levels where batch_id = '00000000-0000-0000-0000-0000000b0002'), 5::numeric, 'B-SOON got its 5 units back');
select is((select qty from stock_levels where batch_id = '00000000-0000-0000-0000-0000000b0003'), 48::numeric, 'B-LATE has 50 - 3 + 1 = 48');
select throws_like($$select public.create_sales_return('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000d0001','[{"line_id":"00000000-0000-0000-0000-00000000e001","qty":3}]'::jsonb)$$, '%cannot return%', 'cannot return more than sold minus already returned');
select throws_like($$select public.create_sales_return('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000d0001','[{"line_id":"00000000-0000-0000-0000-00000000e001","qty":0}]'::jsonb)$$, '%must be positive%', 'quantity must be positive');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000bbbb","role":"authenticated"}', true);
select throws_like($$select public.create_sales_return('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000d0001','[{"line_id":"00000000-0000-0000-0000-00000000e001","qty":1}]'::jsonb)$$, '%Not allowed%', 'a member of another org is refused');
select * from finish();
rollback;
