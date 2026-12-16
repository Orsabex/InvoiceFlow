-- InvoiceFlow Neon: migration 0019 ONLY (ensure_batch). Run once on a database that already has 0001..0018.
-- 0019: ensure_batch — find or create a batch (product + batch no + expiry) so a purchase invoice can receive stock into it.
-- Same rules as receive_stock: batch number required for batch-tracked products, expiry required when the product tracks expiry,
-- an existing batch can never silently change its expiry. SECURITY DEFINER with a fixed search_path; clients cannot write batches directly.
create or replace function public.ensure_batch(
  p_org uuid, p_product uuid, p_batch_no text, p_expiry date default null, p_cost numeric default 0, p_mrp numeric default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare prod products%rowtype; existing batches%rowtype; bid uuid; bn text := nullif(trim(coalesce(p_batch_no,'')), '');
begin
  if not app.has_role(p_org, array['owner','admin','accountant','warehouse']) then raise exception 'Not allowed'; end if;
  select * into prod from products where id = p_product and org_id = p_org;
  if not found then raise exception 'Product not found in this organization'; end if;
  if prod.kind <> 'goods' then raise exception 'Only goods hold stock'; end if;
  if not prod.track_batches then raise exception 'This product does not track batches'; end if;
  if bn is null then raise exception 'Batch number is required for batch-tracked product'; end if;
  if prod.track_expiry and p_expiry is null then raise exception 'Expiry date is required for this product'; end if;
  select * into existing from batches where org_id = p_org and product_id = p_product and batch_no = bn;
  if found then
    if existing.expiry_date is distinct from p_expiry then
      raise exception 'Batch % already exists with a different expiry date', bn; end if;
    return existing.id;
  end if;
  insert into batches (org_id, product_id, batch_no, expiry_date, cost, mrp)
  values (p_org, p_product, bn, p_expiry, coalesce(p_cost, 0), p_mrp) returning id into bid;
  return bid;
end $$;
revoke execute on function public.ensure_batch(uuid,uuid,text,date,numeric,numeric) from public;
grant execute on function public.ensure_batch(uuid,uuid,text,date,numeric,numeric) to authenticated;
