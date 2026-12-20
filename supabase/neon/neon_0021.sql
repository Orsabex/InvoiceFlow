-- InvoiceFlow Neon: migration 0021 ONLY (create_sales_return). Run once on a database that already has 0001..0020. Safe to run twice.
-- 0021: sales return. create_sales_return builds a DRAFT sales_return linked to the original invoice; the client then calls issue_document on it
-- (stock goes back with reason return_in, the ledger reverses the sale). The server decides the lines so the batches are right:
--   * a line that was sold with an explicit batch goes back to that batch;
--   * a batch-tracked line that was FEFO-allocated at issue goes back to the batches it was taken from, in the same order, never more than was taken from each;
--   * a line can never be returned more than was sold minus what earlier returns already took back.
-- SECURITY DEFINER with a fixed search_path; the helper below is not callable by clients.
create or replace function app.insert_return_line(
  p_ret uuid, p_org uuid, p_no int, l document_lines, p_qty numeric, p_ratio numeric, p_batch uuid)
returns void language plpgsql set search_path = public as $$
declare gross numeric; disc numeric; tax numeric; tot numeric;
begin
  if p_qty = l.qty then
    disc := l.discount_amt; tax := l.tax_amt; tot := l.line_total;
  else
    gross := round(p_qty * l.unit_price, 2); disc := round(gross * l.discount_pct / 100, 2);
    tax := round((gross - disc) * l.tax_rate / 100, 2); tot := gross - disc + tax;
  end if;
  insert into document_lines (doc_id, org_id, line_no, product_id, description, qty, unit, qty_base, unit_price, discount_pct, discount_amt,
                              tax_rate, tax_amt, line_total, warehouse_id, batch_id, attrs)
  values (p_ret, p_org, p_no, l.product_id, l.description, p_qty, l.unit, case when l.product_id is null then null else p_qty * p_ratio end, l.unit_price,
          l.discount_pct, disc, l.tax_rate, tax, tot, l.warehouse_id, p_batch, jsonb_build_object('orig_line', l.id));
end $$;
revoke execute on function app.insert_return_line(uuid,uuid,int,document_lines,numeric,numeric,uuid) from public;

create or replace function public.create_sales_return(p_org uuid, p_original uuid, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  orig documents%rowtype; it jsonb; l document_lines%rowtype; prod products%rowtype; m record;
  q numeric; already numeric; ratio numeric; remaining numeric; returned_b numeric; take numeric; rid uuid; n int := 0;
begin
  if not app.has_role(p_org, array['owner','admin','accountant','cashier','salesman']) then raise exception 'Not allowed'; end if;
  select * into orig from documents where id = p_original and org_id = p_org;
  if not found then raise exception 'Invoice not found in this organization'; end if;
  if orig.doc_type not in ('sales_invoice','tax_invoice','export_invoice','pos_receipt') then raise exception 'Only a sales invoice can be returned'; end if;
  if orig.status not in ('issued','sent','partially_paid','paid','overdue','returned') then raise exception 'Only an issued invoice can be returned'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Choose at least one line to return'; end if;

  insert into documents (org_id, doc_type, status, party_id, related_doc_id, currency, fx_rate)
  values (p_org, 'sales_return', 'draft', orig.party_id, orig.id, orig.currency, orig.fx_rate) returning id into rid;

  for it in select * from jsonb_array_elements(p_items) loop
    q := (it ->> 'qty')::numeric;
    if q is null or q <= 0 then raise exception 'Return quantity must be positive'; end if;
    select * into l from document_lines where id = (it ->> 'line_id')::uuid and doc_id = orig.id;
    if not found then raise exception 'Line does not belong to this invoice'; end if;
    select coalesce(sum(rl.qty), 0) into already from document_lines rl join documents rd on rd.id = rl.doc_id
     where rd.related_doc_id = orig.id and rd.doc_type = 'sales_return' and rd.status <> 'cancelled' and rl.attrs ->> 'orig_line' = l.id::text;
    if q > l.qty - already then
      raise exception 'Line %: cannot return % (sold %, already returned %)', l.line_no, q, l.qty, already; end if;
    ratio := case when l.qty = 0 then 1 else coalesce(l.qty_base, l.qty) / l.qty end;
    select * into prod from products where id = l.product_id;

    if l.product_id is not null and prod.track_batches and l.batch_id is null then
      remaining := q * ratio;
      for m in select sm.batch_id, sum(-sm.qty_delta) as sold_b from stock_movements sm join batches bb on bb.id = sm.batch_id
                where sm.doc_line_id = l.id and sm.reason = 'sale'
                group by sm.batch_id, bb.expiry_date, bb.batch_no order by bb.expiry_date nulls last, bb.batch_no loop
        exit when remaining <= 0;
        select coalesce(sum(rl.qty_base), 0) into returned_b from document_lines rl join documents rd on rd.id = rl.doc_id
         where rd.related_doc_id = orig.id and rd.doc_type = 'sales_return' and rd.status <> 'cancelled'
           and rl.attrs ->> 'orig_line' = l.id::text and rl.batch_id = m.batch_id;
        take := least(m.sold_b - returned_b, remaining);
        if take > 0 then
          n := n + 1; perform app.insert_return_line(rid, p_org, n, l, take / ratio, ratio, m.batch_id); remaining := remaining - take;
        end if;
      end loop;
      if remaining > 0 then raise exception 'Line %: could not trace the batches that were sold', l.line_no; end if;
    else
      n := n + 1; perform app.insert_return_line(rid, p_org, n, l, q, ratio, l.batch_id);
    end if;
  end loop;

  update documents d set
    subtotal = (select coalesce(sum(round(qty * unit_price, 2)), 0) from document_lines where doc_id = rid),
    discount_total = (select coalesce(sum(discount_amt), 0) from document_lines where doc_id = rid),
    tax_total = (select coalesce(sum(tax_amt), 0) from document_lines where doc_id = rid),
    grand_total = (select coalesce(sum(line_total), 0) from document_lines where doc_id = rid)
  where d.id = rid;
  return rid;
end $$;
revoke execute on function public.create_sales_return(uuid,uuid,jsonb) from public;
grant execute on function public.create_sales_return(uuid,uuid,jsonb) to authenticated;

-- Check: must be true.
select to_regprocedure('public.create_sales_return(uuid,uuid,jsonb)') is not null as has_create_sales_return;
