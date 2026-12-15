-- remove_stock (0018): write-off / count correction, role and tenant guards, no negative stock.
begin;
create extension if not exists pgtap;
select plan(11);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A'),('00000000-0000-0000-0000-0000000000b1','B');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null),
                               ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000bbbb','owner',null);
insert into warehouses (id,org_id,name) values ('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000a1','W-A'),
                                               ('00000000-0000-0000-0000-00000000bb01','00000000-0000-0000-0000-0000000000b1','W-B');
insert into products (id,org_id,sku,name,track_batches,track_expiry) values
 ('00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000000a1','M','Med',true,true),
 ('00000000-0000-0000-0000-00000000aa04','00000000-0000-0000-0000-0000000000a1','N','Plain',false,false);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);

select lives_ok($$select public.receive_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03',10,'B1',current_date+90,5,8)$$, 'setup: receive 10 of batch B1');
select lives_ok($$select public.remove_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03',
  (select id from batches where batch_no='B1' and org_id='00000000-0000-0000-0000-0000000000a1'),3,'damage')$$, 'write off 3 damaged units');
select is((select qty from stock_levels where product_id='00000000-0000-0000-0000-00000000aa03'), 7::numeric, 'stock level is now 7');
select is((select reason from stock_movements where qty_delta = -3 and org_id='00000000-0000-0000-0000-0000000000a1'), 'damage', 'movement recorded with reason damage');
select throws_like($$select public.remove_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03',
  (select id from batches where batch_no='B1' and org_id='00000000-0000-0000-0000-0000000000a1'),8,'damage')$$, '%in stock; cannot remove%', 'cannot remove more than is in stock');
select throws_like($$select public.remove_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa03',null,1,'damage')$$,
  '%Choose the batch%', 'batch product needs a batch');
select throws_like($$select public.remove_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa04',
  (select id from batches where batch_no='B1' and org_id='00000000-0000-0000-0000-0000000000a1'),1,'damage')$$, '%does not track batches%', 'non-batch product refuses a batch');
select throws_like($$select public.remove_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa04',null,0,'damage')$$,
  '%Quantity must be positive%', 'quantity must be positive');
select throws_like($$select public.remove_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa04',null,1,'sale')$$,
  '%Invalid reason%', 'only damage or adjustment reasons');
select throws_like($$select public.remove_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000bb01','00000000-0000-0000-0000-00000000aa04',null,1,'damage')$$,
  '%Warehouse not found%', 'cannot use another org warehouse');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000bbbb","role":"authenticated"}', true);
select throws_like($$select public.remove_stock('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-00000000aa04',null,1,'damage')$$,
  '%Not allowed%', 'a member of another org cannot remove stock');
select * from finish();
rollback;
