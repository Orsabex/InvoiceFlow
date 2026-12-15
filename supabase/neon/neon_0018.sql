-- InvoiceFlow Neon: migration 0018 ONLY (remove_stock). Run once on a database that already has 0001..0017.
-- Same text as migrations/0018_remove_stock.sql with auth.uid() replaced by (auth.user_id())::uuid.
-- 0018: remove stock (damage / expiry write-off / count correction). Mirror of receive_stock for the negative side.
-- Clients cannot write stock_movements directly; this SECURITY DEFINER function (fixed search_path) is the only way to
-- take stock out outside of a sale. It never lets a level go below zero and records the movement with the caller as author.
create or replace function public.remove_stock(
  p_org uuid, p_warehouse uuid, p_product uuid, p_batch uuid, p_qty numeric, p_reason text default 'damage')
returns void language plpgsql security definer set search_path = public as $$
declare prod products%rowtype; have numeric;
begin
  if not app.has_role(p_org, array['owner','admin','warehouse']) then raise exception 'Not allowed'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be positive'; end if;
  if p_reason not in ('damage','adjustment') then raise exception 'Invalid reason'; end if;
  select * into prod from products where id = p_product and org_id = p_org;
  if not found then raise exception 'Product not found in this organization'; end if;
  if prod.kind <> 'goods' then raise exception 'Only goods hold stock'; end if;
  if not exists (select 1 from warehouses where id = p_warehouse and org_id = p_org) then
    raise exception 'Warehouse not found in this organization'; end if;
  if prod.track_batches then
    if p_batch is null then raise exception 'Choose the batch to remove stock from'; end if;
    if not exists (select 1 from batches where id = p_batch and org_id = p_org and product_id = p_product) then
      raise exception 'Batch not found for this product'; end if;
  elsif p_batch is not null then
    raise exception 'This product does not track batches';
  end if;
  select coalesce(sum(qty), 0) into have from stock_levels
   where warehouse_id = p_warehouse and product_id = p_product and batch_id is not distinct from p_batch;
  if have < p_qty then raise exception 'Only % in stock; cannot remove %', have, p_qty; end if;
  insert into stock_movements (org_id, warehouse_id, product_id, batch_id, qty_delta, reason, created_by)
  values (p_org, p_warehouse, p_product, p_batch, -p_qty, p_reason, (auth.user_id())::uuid);
end $$;
revoke execute on function public.remove_stock(uuid,uuid,uuid,uuid,numeric,text) from public;
grant execute on function public.remove_stock(uuid,uuid,uuid,uuid,numeric,text) to authenticated;
