-- ensure_batch (0019): find-or-create a batch for purchase receiving; same guards as receive_stock.
begin;
create extension if not exists pgtap;
select plan(9);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A'),('00000000-0000-0000-0000-0000000000b1','B');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null),
                               ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000bbbb','owner',null);
insert into products (id,org_id,sku,name,track_batches,track_expiry) values
 ('00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000000a1','M','Med',true,true),
 ('00000000-0000-0000-0000-00000000aa04','00000000-0000-0000-0000-0000000000a1','N','Plain',false,false),
 ('00000000-0000-0000-0000-00000000bb03','00000000-0000-0000-0000-0000000000b1','X','Other org item',false,false);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);

select lives_ok($$select public.ensure_batch('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa03','B9',current_date+200,5,8)$$, 'creates a new batch');
select is((select count(*)::int from batches where batch_no='B9' and org_id='00000000-0000-0000-0000-0000000000a1'), 1, 'exactly one batch row exists');
select is(public.ensure_batch('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa03','B9',current_date+200,5,8)::text,
          (select id::text from batches where batch_no='B9' and org_id='00000000-0000-0000-0000-0000000000a1'), 'second call returns the same batch (no duplicate)');
select throws_like($$select public.ensure_batch('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa03','B9',current_date+10)$$,
  '%different expiry%', 'an existing batch cannot silently change expiry');
select throws_like($$select public.ensure_batch('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa03','   ',current_date+10)$$,
  '%Batch number is required%', 'blank batch number is refused');
select throws_like($$select public.ensure_batch('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa03','B10',null)$$,
  '%Expiry date is required%', 'expiry-tracked product needs an expiry date');
select throws_like($$select public.ensure_batch('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa04','B1',null)$$,
  '%does not track batches%', 'non-batch product has no batches');
select throws_like($$select public.ensure_batch('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000bb03','B1',null)$$,
  '%Product not found%', 'cannot use another org product');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000bbbb","role":"authenticated"}', true);
select throws_like($$select public.ensure_batch('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa03','B11',current_date+10)$$,
  '%Not allowed%', 'a member of another org is refused');
select * from finish();
rollback;
