-- InvoiceFlow 0004. STATUS: written, NOT executed.
-- 1) Close cross-tenant reference hole: a line/document could point at another org's product/warehouse/batch/party.
create or replace function app.check_line_tenant() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from documents where id = new.doc_id and org_id = new.org_id) then
    raise exception 'Line org does not match document org'; end if;
  if new.product_id is not null and not exists (select 1 from products where id = new.product_id and org_id = new.org_id) then
    raise exception 'Product belongs to another organization'; end if;
  if new.warehouse_id is not null and not exists (select 1 from warehouses where id = new.warehouse_id and org_id = new.org_id) then
    raise exception 'Warehouse belongs to another organization'; end if;
  if new.batch_id is not null and not exists (select 1 from batches where id = new.batch_id and org_id = new.org_id) then
    raise exception 'Batch belongs to another organization'; end if;
  return new;
end $$;
create trigger trg_line_tenant before insert or update on document_lines
  for each row execute function app.check_line_tenant();

create or replace function app.check_doc_tenant() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.party_id is not null and not exists (select 1 from parties where id = new.party_id and org_id = new.org_id) then
    raise exception 'Party belongs to another organization'; end if;
  if new.branch_id is not null and not exists (select 1 from branches where id = new.branch_id and org_id = new.org_id) then
    raise exception 'Branch belongs to another organization'; end if;
  return new;
end $$;
create trigger trg_doc_tenant before insert or update on documents
  for each row execute function app.check_doc_tenant();

-- 2) Receive stock (opening balance / positive adjustment). Clients cannot write stock_movements directly.
create or replace function public.receive_stock(
  p_org uuid, p_warehouse uuid, p_product uuid, p_qty numeric,
  p_batch_no text default null, p_expiry date default null,
  p_cost numeric default 0, p_mrp numeric default null, p_reason text default 'opening')
returns void language plpgsql security definer set search_path = public as $$
declare prod products%rowtype; bid uuid; existing batches%rowtype; bn text := nullif(trim(coalesce(p_batch_no,'')), '');
begin
  if not app.has_role(p_org, array['owner','admin','warehouse']) then raise exception 'Not allowed'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be positive'; end if;
  if p_reason not in ('opening','adjustment') then raise exception 'Invalid reason'; end if;
  select * into prod from products where id = p_product and org_id = p_org;
  if not found then raise exception 'Product not found in this organization'; end if;
  if prod.kind <> 'goods' then raise exception 'Only goods hold stock'; end if;
  if not exists (select 1 from warehouses where id = p_warehouse and org_id = p_org) then
    raise exception 'Warehouse not found in this organization'; end if;

  if prod.track_batches then
    if bn is null then raise exception 'Batch number is required for batch-tracked product'; end if;
    if prod.track_expiry and p_expiry is null then raise exception 'Expiry date is required for this product'; end if;
    select * into existing from batches where org_id = p_org and product_id = p_product and batch_no = bn;
    if found then
      if existing.expiry_date is distinct from p_expiry then
        raise exception 'Batch % already exists with a different expiry date', bn; end if;
      bid := existing.id;
    else
      insert into batches (org_id, product_id, batch_no, expiry_date, cost, mrp)
      values (p_org, p_product, bn, p_expiry, coalesce(p_cost,0), p_mrp) returning id into bid;
    end if;
  end if;

  insert into stock_movements (org_id, warehouse_id, product_id, batch_id, qty_delta, reason, created_by)
  values (p_org, p_warehouse, p_product, bid, p_qty, p_reason, auth.uid());
end $$;
revoke execute on function public.receive_stock(uuid,uuid,uuid,numeric,text,date,numeric,numeric,text) from public;
grant execute on function public.receive_stock(uuid,uuid,uuid,numeric,text,date,numeric,numeric,text) to authenticated;
