-- InvoiceFlow 0015: customer region + credit-limit control. STATUS: written, NOT executed.
-- GAP FIXED: `write_parties` lets cashiers/salesmen edit customers, which also let them raise a customer's credit limit.
-- Credit limits may now be set only by owner/admin/accountant (enforced here, not just in the UI). 0 = no limit set.
alter table parties add column if not exists region text;
alter table parties add constraint parties_credit_limit_nonneg check (credit_limit >= 0);

create or replace function app.guard_credit_limit() returns trigger language plpgsql as $$
begin
  if ((tg_op = 'INSERT' and new.credit_limit <> 0) or (tg_op = 'UPDATE' and new.credit_limit is distinct from old.credit_limit))
     and not app.has_role(new.org_id, array['owner','admin','accountant']) then
    raise exception 'Only an owner, admin or accountant can set credit limits';
  end if;
  return new;
end $$;
create trigger trg_guard_credit_limit before insert or update on parties for each row execute function app.guard_credit_limit();
