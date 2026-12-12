-- STATUS: written, NOT executed. Needs 0001-0010.
begin;
create extension if not exists pgtap;
alter table memberships disable trigger trg_limit_users;
alter table warehouses disable trigger trg_limit_warehouses;
alter table devices disable trigger trg_limit_devices;
select plan(6);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null),
                               ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000cccc','cashier',null);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000cccc","role":"authenticated"}', true);
select throws_like($$select public.update_org_settings('00000000-0000-0000-0000-0000000000a1','{"default_paper":"roll:58"}')$$, '%Not allowed%', 'cashier cannot change company settings');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select lives_ok($$select public.update_org_settings('00000000-0000-0000-0000-0000000000a1','{"default_paper":"roll:58"}')$$, 'owner sets a 58 mm roll default');
select is((select settings->>'default_paper' from organizations where id='00000000-0000-0000-0000-0000000000a1'), 'roll:58', 'value stored');
select throws_like($$select public.update_org_settings('00000000-0000-0000-0000-0000000000a1','{"default_paper":"roll:500"}')$$, '%between 30 and 210%', 'out-of-range width rejected');
select throws_like($$select public.update_org_settings('00000000-0000-0000-0000-0000000000a1','{"default_paper":"letter"}')$$, '%Invalid paper%', 'unknown paper rejected');
select throws_like($$select public.update_org_settings('00000000-0000-0000-0000-0000000000a1','{"evil":"x"}')$$, '%Unknown setting%', 'unknown keys rejected');
select * from finish();
rollback;
