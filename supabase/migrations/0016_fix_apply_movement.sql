-- 0016: fix found by the first real Postgres run (12 Dec 2026).
-- INSERT .. ON CONFLICT DO UPDATE with a negative qty violates CHECK (qty >= 0) before the conflict is resolved,
-- so every stock-out failed. Fix: UPDATE the existing row first; INSERT only when no row exists yet.
create or replace function app.apply_movement() returns trigger language plpgsql as $$
declare nil constant uuid := '00000000-0000-0000-0000-000000000000';
begin
  update stock_levels set qty = qty + new.qty_delta
   where warehouse_id = new.warehouse_id and product_id = new.product_id
     and coalesce(batch_id, nil) = coalesce(new.batch_id, nil);
  if found then return new; end if;
  insert into stock_levels (org_id, warehouse_id, product_id, batch_id, qty)
  values (new.org_id, new.warehouse_id, new.product_id, new.batch_id, new.qty_delta)
  on conflict (warehouse_id, product_id, coalesce(batch_id, '00000000-0000-0000-0000-000000000000'))
  do update set qty = stock_levels.qty + excluded.qty;
  return new;
end $$;
