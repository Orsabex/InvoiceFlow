-- 0020: the signed-in API role must never need schema "auth" itself. Saving a document (audit trigger) and reading own membership
-- (policy) go through SECURITY DEFINER code only. Note: a plain "revoke usage on schema auth" cannot be simulated here (the schema belongs to
-- Supabase's own role), so the structural checks below (definer trigger, policies calling app.uid()) are the regression guard.
begin;
create extension if not exists pgtap;
select plan(8);
insert into organizations (id,name) values ('00000000-0000-0000-0000-0000000000a1','A');
insert into memberships values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aaaa','owner',null);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000aaaa","role":"authenticated"}', true);

select lives_ok($$insert into documents (id,org_id,doc_type,subtotal,tax_total,grand_total) values ('00000000-0000-0000-0000-00000000d001','00000000-0000-0000-0000-0000000000a1','sales_invoice',0,0,0)$$,
  'saving a draft document works (audit trigger runs as definer)');
select is((select count(*)::int from memberships), 1, 'own membership is readable through the own_membership policy');
reset role;
select is(app.uid(), '00000000-0000-0000-0000-00000000aaaa'::uuid, 'app.uid() returns the signed-in user');
select is((select count(*)::int from audit_log where entity = 'document' and entity_id = '00000000-0000-0000-0000-00000000d001'), 1, 'the save wrote one audit row');
select is((select user_id from audit_log where entity = 'document' and entity_id = '00000000-0000-0000-0000-00000000d001' limit 1), '00000000-0000-0000-0000-00000000aaaa'::uuid, 'the audit row carries the signed-in user');
select ok((select prosecdef from pg_proc where oid = 'app.audit_documents()'::regprocedure), 'audit trigger function is SECURITY DEFINER');
select ok((select qual from pg_policies where tablename = 'memberships' and policyname = 'own_membership') like '%app.uid()%', 'own_membership policy calls app.uid(), not auth.uid()');
select ok((select qual from pg_policies where tablename = 'onboarding_state' and policyname = 'own_rows') like '%app.uid()%', 'own_rows policy calls app.uid(), not auth.uid()');
select * from finish();
rollback;
