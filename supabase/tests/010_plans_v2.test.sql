-- STATUS: written, NOT executed. Needs 0001-0013.
begin;
create extension if not exists pgtap;
select plan(5);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select is((select count(*)::int from plans), 4, 'customers see exactly the 4 public plans (custom plan hidden)');
select is((select price_monthly_minor from plans where code = 'plus'), 149900, 'Plus is PKR 1,499 per month (proposal)');
select is((select (limits->>'invoices_per_month')::int from plans where code = 'premium'), 4000, 'Premium allows 4,000 invoices per month');
select is((select (features->>'offline')::boolean from plans where code = 'free'), true, 'offline billing is on in the Free plan');
select ok((select bool_and((features->>'offline')::boolean) from plans), 'offline billing is on in every plan');
select * from finish();
rollback;
