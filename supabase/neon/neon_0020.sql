-- InvoiceFlow Neon: migration 0020 ONLY (API role never touches schema auth). Run once on a database that already has 0001..0019. Safe to run twice.
-- 0020: nothing that runs as the signed-in API role may touch schema "auth" directly.
-- Found on a real Neon project (16 Dec 2026): saving the first document failed with "permission denied for schema auth", because the audit
-- trigger (not SECURITY DEFINER) called (auth.user_id())::uuid as role "authenticated", which has no USAGE on schema auth there (Supabase grants it, Neon does not,
-- and only Neon's own role can change that). Fix: one SECURITY DEFINER wrapper app.uid(), the audit trigger becomes SECURITY DEFINER with a fixed
-- search_path, and the two policies that called (auth.user_id())::uuid as the signed-in role now call app.uid().
create or replace function app.uid() returns uuid language sql stable security definer set search_path = public as $$ select (auth.user_id())::uuid $$;
revoke execute on function app.uid() from public;
grant execute on function app.uid() to authenticated;

create or replace function app.audit_documents() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (org_id, user_id, entity, entity_id, action, before, after)
  values (coalesce(new.org_id, old.org_id), (auth.user_id())::uuid, 'document', coalesce(new.id, old.id), tg_op,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

drop policy if exists own_membership on memberships;
create policy own_membership on memberships using (user_id = app.uid());
drop policy if exists own_rows on onboarding_state;
create policy own_rows on onboarding_state for all using (user_id = app.uid()) with check (user_id = app.uid());

-- Check: both must be true.
select (select prosecdef from pg_proc where oid = 'app.audit_documents()'::regprocedure) as audit_is_definer, to_regprocedure('app.uid()') is not null as has_app_uid;
