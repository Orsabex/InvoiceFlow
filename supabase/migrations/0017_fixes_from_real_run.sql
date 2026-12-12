-- 0017: two bugs found by the real Postgres run (12 Dec 2026).
create or replace function app.check_compliance_tenant() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'premises_licences' then
    if new.branch_id is not null
       and not exists (select 1 from branches where id = new.branch_id and org_id = new.org_id) then
      raise exception 'Branch belongs to another organization'; end if;
  elsif tg_table_name = 'qualified_persons' then
    if new.premises_licence_id is not null
       and not exists (select 1 from premises_licences where id = new.premises_licence_id and org_id = new.org_id) then
      raise exception 'Licence belongs to another organization'; end if;
  end if;
  return new;
end $$;

create or replace function app.guard_credit_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if ((tg_op = 'INSERT' and new.credit_limit <> 0) or (tg_op = 'UPDATE' and new.credit_limit is distinct from old.credit_limit))
     and not app.has_role(new.org_id, array['owner','admin','accountant']) then
    raise exception 'Only an owner, admin or accountant can set credit limits';
  end if;
  return new;
end $$;
