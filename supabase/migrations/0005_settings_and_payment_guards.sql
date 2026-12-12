-- InvoiceFlow 0005. STATUS: written, NOT executed.
-- organizations has no client write policy, so renaming goes through a checked function.
create or replace function public.rename_organization(p_org uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app.has_role(p_org, array['owner','admin']) then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_name),'') = '' then raise exception 'Business name required'; end if;
  update organizations set name = trim(p_name) where id = p_org;
end $$;
revoke execute on function public.rename_organization(uuid, text) from public;
grant execute on function public.rename_organization(uuid, text) to authenticated;

-- A payment IN may only settle sales-side documents; a payment OUT only purchase-side documents.
create or replace function app.check_alloc_direction() returns trigger
language plpgsql security definer set search_path = public as $$
declare dir text; dt text; po uuid; dorg uuid;
begin
  select direction, org_id into dir, po from payments where id = new.payment_id;
  select doc_type, org_id into dt, dorg from documents where id = new.doc_id;
  if po is distinct from dorg then raise exception 'Payment and document belong to different organizations'; end if;
  if dir = 'in'  and dt not in ('sales_invoice','tax_invoice','pos_receipt','export_invoice','debit_note','advance_receipt') then
    raise exception 'A received payment cannot be allocated to a % document', dt; end if;
  if dir = 'out' and dt not in ('purchase_invoice','credit_note') then
    raise exception 'A paid-out payment cannot be allocated to a % document', dt; end if;
  return new;
end $$;
create trigger trg_alloc_direction before insert on payment_allocations
  for each row execute function app.check_alloc_direction();
