-- InvoiceFlow 0003: onboarding. STATUS: written, NOT executed.
-- A new user has no org and clients cannot insert organizations (no write policy), so onboarding is a function.
create or replace function public.create_organization(p_name text, p_modes text[] default '{general}')
returns uuid language plpgsql security definer set search_path = public as $$
declare oid uuid; bid uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if coalesce(trim(p_name),'') = '' then raise exception 'Business name required'; end if;
  insert into organizations (name, modes) values (trim(p_name), p_modes) returning id into oid;
  insert into memberships (org_id, user_id, role) values (oid, auth.uid(), 'owner');
  insert into branches (org_id, name) values (oid, 'Main branch') returning id into bid;
  insert into warehouses (org_id, branch_id, name) values (oid, bid, 'Main store');
  perform app.seed_accounts(oid);
  return oid;
end $$;
revoke execute on function public.create_organization(text, text[]) from public;
grant execute on function public.create_organization(text, text[]) to authenticated;
