-- STATUS: written, NOT executed. Needs 0001-0015.
begin;
create extension if not exists pgtap;
alter table memberships disable trigger trg_limit_users;
alter table warehouses disable trigger trg_limit_warehouses;
alter table devices disable trigger trg_limit_devices;
select plan(5);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000cccc','cashier',null),
                               ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000dddd','accountant',null);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000cccc","role":"authenticated"}', true);
select lives_ok($$insert into parties (id,org_id,name,region) values ('00000000-0000-0000-0000-00000000aa02','00000000-0000-0000-0000-0000000000a1','Ali Store','Lahore')$$, 'a cashier can add a customer without a credit limit');
select throws_like($$insert into parties (org_id,name,credit_limit) values ('00000000-0000-0000-0000-0000000000a1','Big Spender',999999)$$, '%credit limits%', 'a cashier cannot create a customer with a credit limit');
select throws_like($$update parties set credit_limit = 500000 where id = '00000000-0000-0000-0000-00000000aa02'$$, '%credit limits%', 'a cashier cannot raise a credit limit');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000dddd","role":"authenticated"}', true);
select lives_ok($$update parties set credit_limit = 300 where id = '00000000-0000-0000-0000-00000000aa02'$$, 'an accountant can set a credit limit');
select throws_like($$update parties set credit_limit = -5 where id = '00000000-0000-0000-0000-00000000aa02'$$, '%parties_credit_limit_nonneg%', 'negative limits are rejected');
select * from finish();
rollback;
