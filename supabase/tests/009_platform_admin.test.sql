-- STATUS: written, NOT executed. Needs 0001-0012.
begin;
create extension if not exists pgtap;
select plan(8);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','Customer A');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null);
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-0000000000f1');
select app.seed_accounts('00000000-0000-0000-0000-0000000000a1');
insert into documents (id,org_id,doc_type,subtotal,grand_total) values ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1','sales_invoice',100,100);
insert into document_lines (doc_id,org_id,line_no,description,qty,unit_price,line_total) values ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-0000000000a1',1,'Service',1,100,100);

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select throws_like($$select * from public.admin_list_orgs()$$, '%Not allowed%', 'a normal customer cannot use admin functions');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', true);
select is((select count(*)::int from public.admin_list_orgs()), 1, 'platform admin sees the account summary');
select is((select count(*)::int from documents), 0, 'platform admin cannot read customer documents (no default access to business data)');
select throws_like($$select public.admin_set_plan('00000000-0000-0000-0000-0000000000a1','plus','active',null,'')$$, '%reason is required%', 'every admin action needs a reason');
select lives_ok($$select public.admin_set_plan('00000000-0000-0000-0000-0000000000a1','plus','active',null,'pilot customer')$$, 'admin can assign a plan');
select public.admin_set_org_status('00000000-0000-0000-0000-0000000000a1','suspended','unpaid invoice');
select is((select count(*)::int from public.admin_audit()), 2, 'both actions are in the audit log');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select throws_like($$select public.issue_document('00000000-0000-0000-0000-0000000d0001')$$, 'Account suspended%', 'suspended account cannot issue new invoices');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', true);
select public.admin_set_org_status('00000000-0000-0000-0000-0000000000a1','active','paid');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);
select lives_ok($$select public.issue_document('00000000-0000-0000-0000-0000000d0001')$$, 'after reactivation issuing works again');
select * from finish();
rollback;
