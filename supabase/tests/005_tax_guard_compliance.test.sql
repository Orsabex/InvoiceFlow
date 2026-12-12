-- STATUS: written, NOT executed. Needs 0001-0007.
begin;
create extension if not exists pgtap;
alter table memberships disable trigger trg_limit_users;
alter table warehouses disable trigger trg_limit_warehouses;
alter table devices disable trigger trg_limit_devices;
select plan(5);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null),
                               ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000cccc','cashier',null);
select app.seed_accounts('00000000-0000-0000-0000-0000000000a1');
insert into documents (id,org_id,doc_type,status,doc_no,tax_irn)
  values ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1','tax_invoice','issued','TINV-1','IRN-TEST-1');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select throws_like($$select public.cancel_document('00000000-0000-0000-0000-0000000d0001','mistake in amount')$$, '%tax authority%', 'tax-submitted invoice cannot be cancelled internally');
select lives_ok($$insert into premises_licences (org_id,licence_type,licence_no,expires_on) values ('00000000-0000-0000-0000-0000000000a1','retail pharmacy','L-1', current_date - 1)$$, 'owner can record a licence');
select is((select count(*)::int from compliance_alerts where alert = 'expired'), 1, 'expired licence raises an alert');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000cccc","role":"authenticated"}', true);
select throws_like($$insert into premises_licences (org_id,licence_type,licence_no) values ('00000000-0000-0000-0000-0000000000a1','x','L-2')$$, '%row-level security%', 'cashier cannot write licences');
reset role;
select throws_like($$update documents set tax_irn = 'CHANGED' where id='00000000-0000-0000-0000-0000000d0001'$$, '%immutable%', 'tax reference is immutable once set');
select * from finish();
rollback;
