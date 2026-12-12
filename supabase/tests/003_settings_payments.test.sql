-- STATUS: written, NOT executed. Needs 0001-0005.
begin;
create extension if not exists pgtap;
alter table memberships disable trigger trg_limit_users;
alter table warehouses disable trigger trg_limit_warehouses;
alter table devices disable trigger trg_limit_devices;
select plan(4);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null),
                               ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000cccc','cashier',null);
select app.seed_accounts('00000000-0000-0000-0000-0000000000a1');
insert into documents (id,org_id,doc_type,status,doc_no,subtotal,grand_total)
  values ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1','purchase_invoice','issued','PI-1',100,100);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000cccc","role":"authenticated"}', true);
select throws_like($$select public.rename_organization('00000000-0000-0000-0000-0000000000a1','Hacked')$$, '%Not allowed%', 'cashier cannot rename org');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select lives_ok($$select public.rename_organization('00000000-0000-0000-0000-0000000000a1','New Name')$$, 'owner can rename');
select throws_like($$select public.record_payment('00000000-0000-0000-0000-0000000000a1',null,'cash',100,'in',
  '[{"doc_id":"00000000-0000-0000-0000-0000000d0001","amount":100}]')$$, '%cannot be allocated%', 'payment IN cannot settle a purchase invoice');
select lives_ok($$select public.record_payment('00000000-0000-0000-0000-0000000000a1',null,'cash',100,'out',
  '[{"doc_id":"00000000-0000-0000-0000-0000000d0001","amount":100}]')$$, 'payment OUT settles purchase invoice');
select * from finish();
rollback;
