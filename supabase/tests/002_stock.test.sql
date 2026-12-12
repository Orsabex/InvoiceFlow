-- STATUS: written, NOT executed. Needs 0001-0004 applied.
begin;
create extension if not exists pgtap;
select plan(6);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A'),('00000000-0000-0000-0000-0000000000b1','B');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null),
                               ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000bbbb','owner',null);
insert into warehouses (id,org_id,name) values ('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000a1','W-A'),
                                               ('00000000-0000-0000-0000-00000000bb01','00000000-0000-0000-0000-0000000000b1','W-B');
insert into products (id,org_id,sku,name,track_batches,track_expiry) values
 ('00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000000a1','M','Med',true,true),
 ('00000000-0000-0000-0000-00000000bb03','00000000-0000-0000-0000-0000000000b1','X','Other org item',false,false);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);

select throws_like($$select public.receive_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03',10)$$,
  '%Batch number is required%', 'batch product needs batch no');
select throws_like($$select public.receive_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03',10,'B1',null)$$,
  '%Expiry date is required%', 'expiry product needs expiry');
select lives_ok($$select public.receive_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03',10,'B1',current_date+90,5,8)$$, 'valid receipt works');
select throws_like($$select public.receive_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03',5,'B1',current_date+10)$$,
  '%different expiry%', 'same batch cannot silently change expiry');
select throws_like($$select public.receive_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000bb01','00000000-0000-0000-0000-00000000aa03',5,'B2',current_date+10)$$,
  '%Warehouse not found%', 'cannot receive into another org warehouse');
-- cross-tenant line reference blocked
reset role;
insert into documents (id,org_id,doc_type) values ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1','sales_invoice');
select throws_like($$insert into document_lines (doc_id,org_id,line_no,product_id,description,qty,unit_price,line_total)
  values ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1',1,'00000000-0000-0000-0000-00000000bb03','x',1,1,1)$$,
  '%another organization%', 'line cannot reference another org product');
select * from finish();
rollback;
