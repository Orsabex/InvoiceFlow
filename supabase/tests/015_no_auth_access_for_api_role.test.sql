-- 0020: the signed-in API role must be able to work even when it has NO access to schema "auth" (the situation on Neon).
begin;
create extension if not exists pgtap;
select plan(6);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null);
revoke usage on schema auth from authenticated;      -- simulate Neon; rolled back with the transaction
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);

select is(app.uid(), '00000000-0000-0000-0000-00000000aaaa'::uuid, 'app.uid() returns the signed-in user');
select lives_ok($$insert into documents (id,org_id,doc_type,subtotal,tax_total,grand_total) values ('00000000-0000-0000-0000-00000000d001','00000000-0000-0000-0000-0000000000a1','sales_invoice',0,0,0)$$,
  'saving a draft document works without access to schema auth');
select is((select count(*)::int from memberships), 1, 'own membership is readable through the own_membership policy');
reset role;
select is((select count(*)::int from audit_log where entity = 'document' and entity_id = '00000000-0000-0000-0000-00000000d001'), 1, 'the save wrote one audit row');
select is((select user_id from audit_log where entity = 'document' and entity_id = '00000000-0000-0000-0000-00000000d001' limit 1), '00000000-0000-0000-0000-00000000aaaa'::uuid, 'the audit row carries the signed-in user');
select ok((select prosecdef from pg_proc where oid = 'app.audit_documents()'::regprocedure), 'audit trigger function is SECURITY DEFINER');
select * from finish();
rollback;
