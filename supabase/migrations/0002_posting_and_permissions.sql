-- InvoiceFlow 0002: permissions, FEFO, posting (stock + ledger), payments
-- STATUS: written, NOT executed against a database (no Postgres in authoring env).
-- Known scope limits: no COGS posting yet, no per-line tax rounding rules, no FBR hooks.

-- ───────── Role helper ─────────
create or replace function app.has_role(p_org uuid, p_roles text[]) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from memberships
                  where org_id = p_org and user_id = auth.uid() and role = any(p_roles)) $$;

-- ───────── RLS rebuild: members can READ; writes only by role; sensitive tables write via functions only ─────────
do $$
declare t text;
begin
  foreach t in array array['branches','warehouses','parties','products','batches','stock_levels',
    'stock_movements','document_sequences','documents','document_lines','audit_log','payments',
    'accounts','journal_entries','journal_lines'] loop
    execute format('drop policy if exists tenant_isolation on %I', t);
    execute format('create policy member_read on %I for select using (org_id in (select app.my_orgs()))', t);
  end loop;
end $$;

-- Direct client writes allowed only on master data and DRAFT documents.
create policy write_branches   on branches   for all
  using (app.has_role(org_id, array['owner','admin'])) with check (app.has_role(org_id, array['owner','admin']));
create policy write_warehouses on warehouses for all
  using (app.has_role(org_id, array['owner','admin'])) with check (app.has_role(org_id, array['owner','admin']));
create policy write_parties    on parties    for all
  using (app.has_role(org_id, array['owner','admin','accountant','cashier','salesman']))
  with check (app.has_role(org_id, array['owner','admin','accountant','cashier','salesman']));
create policy write_products   on products   for all
  using (app.has_role(org_id, array['owner','admin','warehouse'])) with check (app.has_role(org_id, array['owner','admin','warehouse']));
create policy write_batches    on batches    for all
  using (app.has_role(org_id, array['owner','admin','warehouse'])) with check (app.has_role(org_id, array['owner','admin','warehouse']));
create policy write_accounts   on accounts   for all
  using (app.has_role(org_id, array['owner','admin','accountant'])) with check (app.has_role(org_id, array['owner','admin','accountant']));
create policy write_draft_docs on documents  for all
  using (status = 'draft' and app.has_role(org_id, array['owner','admin','accountant','cashier','salesman']))
  with check (status = 'draft' and app.has_role(org_id, array['owner','admin','accountant','cashier','salesman']));
create policy write_draft_lines on document_lines for all
  using (app.has_role(org_id, array['owner','admin','accountant','cashier','salesman']))
  with check (app.has_role(org_id, array['owner','admin','accountant','cashier','salesman']));
-- stock_levels, stock_movements, journal_*, payments, audit_log, document_sequences: NO write policy => functions only.

-- Gap fix from 0001: tables without org_id had no RLS.
alter table product_units enable row level security;
create policy unit_read  on product_units for select
  using (exists (select 1 from products p where p.id = product_id and p.org_id in (select app.my_orgs())));
create policy unit_write on product_units for all
  using (exists (select 1 from products p where p.id = product_id and app.has_role(p.org_id, array['owner','admin','warehouse'])))
  with check (exists (select 1 from products p where p.id = product_id and app.has_role(p.org_id, array['owner','admin','warehouse'])));
alter table payment_allocations enable row level security;
create policy alloc_read on payment_allocations for select
  using (exists (select 1 from payments p where p.id = payment_id and p.org_id in (select app.my_orgs())));

-- ───────── Default chart of accounts ─────────
create or replace function app.seed_accounts(p_org uuid) returns void
language sql security definer set search_path = public as $$
  insert into accounts (org_id, code, name, type) values
    (p_org,'1000','Cash & Bank','asset'), (p_org,'1100','Accounts Receivable','asset'),
    (p_org,'1300','Inventory','asset'),   (p_org,'1400','Tax Recoverable','asset'),
    (p_org,'2000','Accounts Payable','liability'), (p_org,'2100','Tax Payable','liability'),
    (p_org,'4000','Sales','income'), (p_org,'5000','Cost of Goods Sold','expense')
  on conflict (org_id, code) do nothing $$;

create or replace function app.acct(p_org uuid, p_code text) returns uuid
language plpgsql stable as $$
declare a uuid;
begin
  select id into a from accounts where org_id = p_org and code = p_code;
  if a is null then raise exception 'Account % missing; run app.seed_accounts', p_code; end if;
  return a;
end $$;

-- ───────── FEFO allocation: earliest expiry first, expired batches skipped ─────────
create or replace function app.fefo_allocate(p_wh uuid, p_product uuid, p_qty numeric)
returns table (batch_id uuid, qty numeric)
language plpgsql as $$
declare r record; remaining numeric := p_qty; take numeric;
begin
  for r in
    select sl.batch_id as bid, sl.qty as avail
    from stock_levels sl join batches b on b.id = sl.batch_id
    where sl.warehouse_id = p_wh and sl.product_id = p_product
      and sl.qty - sl.reserved > 0
      and (b.expiry_date is null or b.expiry_date >= current_date)
    order by b.expiry_date nulls last, b.created_order
    for update of sl
  loop
    exit when remaining <= 0;
    take := least(r.avail, remaining);
    batch_id := r.bid; qty := take; remaining := remaining - take;
    return next;
  end loop;
  if remaining > 0 then
    raise exception 'Insufficient non-expired stock (short by %) for product %', remaining, p_product;
  end if;
end $$;
-- ordering tiebreak column
alter table batches add column if not exists created_order bigint generated always as identity;

-- ───────── Issue a document: numbering + stock + ledger in ONE transaction ─────────
create or replace function public.issue_document(p_doc uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  d documents%rowtype; l record; a record; prod products%rowtype; b batches%rowtype;
  dir int := 0; -- -1 stock out, +1 stock in, 0 none
  post text := 'none'; -- 'sale','sale_return','purchase','purchase_return'
  qb numeric; entry uuid; net numeric; prefix text;
begin
  select * into d from documents where id = p_doc for update;
  if not found then raise exception 'Document not found'; end if;
  if not app.has_role(d.org_id, array['owner','admin','accountant','cashier','salesman']) then
    raise exception 'Not allowed'; end if;
  if d.status <> 'draft' then raise exception 'Only draft documents can be issued'; end if;
  if d.grand_total <> d.subtotal - d.discount_total + d.tax_total then
    raise exception 'Totals inconsistent: grand_total <> subtotal - discount + tax'; end if;
  if not exists (select 1 from document_lines where doc_id = p_doc) then
    raise exception 'Document has no lines'; end if;

  case d.doc_type
    when 'sales_invoice','tax_invoice','pos_receipt','export_invoice' then dir := -1; post := 'sale';
    when 'sales_return'     then dir := 1;  post := 'sale_return';
    when 'credit_note'      then post := 'sale_return';          -- money only; stock via linked sales_return
    when 'debit_note'       then post := 'sale';
    when 'grn'              then dir := 1;
    when 'purchase_invoice' then
      if d.related_doc_id is null then dir := 1; end if; post := 'purchase';
    when 'purchase_return'  then dir := -1; post := 'purchase_return';
    else null;  -- quotation, proforma, orders, challan etc.: numbering only
  end case;

  -- number
  prefix := case d.doc_type when 'sales_invoice' then 'INV-' when 'tax_invoice' then 'TINV-'
    when 'pos_receipt' then 'POS-' when 'quotation' then 'QT-' when 'credit_note' then 'CN-'
    when 'debit_note' then 'DN-' when 'purchase_invoice' then 'PI-' when 'grn' then 'GRN-'
    when 'sales_order' then 'SO-' when 'purchase_order' then 'PO-' when 'delivery_challan' then 'DC-'
    else upper(left(d.doc_type, 3)) || '-' end;
  if d.doc_no is null then d.doc_no := app.next_doc_no(d.org_id, d.doc_type, prefix); end if;

  -- stock
  if dir <> 0 then
    begin
      for l in select * from document_lines where doc_id = p_doc and product_id is not null order by line_no loop
        select * into prod from products where id = l.product_id;
        continue when prod.kind <> 'goods';
        if l.warehouse_id is null then raise exception 'Line % needs a warehouse', l.line_no; end if;
        qb := coalesce(l.qty_base, l.qty);
        if dir = -1 then
          if prod.track_batches and l.batch_id is null then
            for a in select * from app.fefo_allocate(l.warehouse_id, l.product_id, qb) loop
              insert into stock_movements (org_id, warehouse_id, product_id, batch_id, qty_delta, reason, doc_id, doc_line_id, created_by)
              values (d.org_id, l.warehouse_id, l.product_id, a.batch_id, -a.qty,
                      case d.doc_type when 'purchase_return' then 'return_out' else 'sale' end, d.id, l.id, auth.uid());
            end loop;
          else
            if l.batch_id is not null then
              select * into b from batches where id = l.batch_id;
              if b.expiry_date is not null and b.expiry_date < current_date and d.doc_type <> 'purchase_return' then
                raise exception 'Batch % is expired and cannot be sold', b.batch_no; end if;
            end if;
            insert into stock_movements (org_id, warehouse_id, product_id, batch_id, qty_delta, reason, doc_id, doc_line_id, created_by)
            values (d.org_id, l.warehouse_id, l.product_id, l.batch_id, -qb,
                    case d.doc_type when 'purchase_return' then 'return_out' else 'sale' end, d.id, l.id, auth.uid());
          end if;
        else
          if prod.track_batches and l.batch_id is null then
            raise exception 'Line % (%): batch is required for batch-tracked product', l.line_no, prod.name; end if;
          insert into stock_movements (org_id, warehouse_id, product_id, batch_id, qty_delta, reason, doc_id, doc_line_id, created_by)
          values (d.org_id, l.warehouse_id, l.product_id, l.batch_id, qb,
                  case d.doc_type when 'sales_return' then 'return_in' else 'purchase' end, d.id, l.id, auth.uid());
        end if;
      end loop;
    exception when check_violation then
      raise exception 'Insufficient stock for one or more lines';
    end;
  end if;

  -- ledger
  net := d.subtotal - d.discount_total;
  if post <> 'none' then
    insert into journal_entries (org_id, entry_date, memo, doc_id)
    values (d.org_id, coalesce(d.issue_date, current_date), d.doc_type || ' ' || d.doc_no, d.id) returning id into entry;
    if post = 'sale' then
      insert into journal_lines (entry_id, org_id, account_id, party_id, debit)  values (entry, d.org_id, app.acct(d.org_id,'1100'), d.party_id, d.grand_total);
      insert into journal_lines (entry_id, org_id, account_id, credit) values (entry, d.org_id, app.acct(d.org_id,'4000'), net);
      if d.tax_total > 0 then insert into journal_lines (entry_id, org_id, account_id, credit) values (entry, d.org_id, app.acct(d.org_id,'2100'), d.tax_total); end if;
    elsif post = 'sale_return' then
      insert into journal_lines (entry_id, org_id, account_id, debit) values (entry, d.org_id, app.acct(d.org_id,'4000'), net);
      if d.tax_total > 0 then insert into journal_lines (entry_id, org_id, account_id, debit) values (entry, d.org_id, app.acct(d.org_id,'2100'), d.tax_total); end if;
      insert into journal_lines (entry_id, org_id, account_id, party_id, credit) values (entry, d.org_id, app.acct(d.org_id,'1100'), d.party_id, d.grand_total);
    elsif post = 'purchase' then
      insert into journal_lines (entry_id, org_id, account_id, debit) values (entry, d.org_id, app.acct(d.org_id,'1300'), net);
      if d.tax_total > 0 then insert into journal_lines (entry_id, org_id, account_id, debit) values (entry, d.org_id, app.acct(d.org_id,'1400'), d.tax_total); end if;
      insert into journal_lines (entry_id, org_id, account_id, party_id, credit) values (entry, d.org_id, app.acct(d.org_id,'2000'), d.party_id, d.grand_total);
    elsif post = 'purchase_return' then
      insert into journal_lines (entry_id, org_id, account_id, party_id, debit) values (entry, d.org_id, app.acct(d.org_id,'2000'), d.party_id, d.grand_total);
      insert into journal_lines (entry_id, org_id, account_id, credit) values (entry, d.org_id, app.acct(d.org_id,'1300'), net);
      if d.tax_total > 0 then insert into journal_lines (entry_id, org_id, account_id, credit) values (entry, d.org_id, app.acct(d.org_id,'1400'), d.tax_total); end if;
    end if;
  end if;

  update documents set status = 'issued', doc_no = d.doc_no,
         issue_date = coalesce(issue_date, current_date) where id = p_doc;
  return d.doc_no;
end $$;

-- ───────── Record payment (idempotent for offline retries) ─────────
create or replace function public.record_payment(
  p_org uuid, p_party uuid, p_method text, p_amount numeric, p_direction text,
  p_allocations jsonb default '[]', p_client_uuid uuid default null, p_reference text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid; al jsonb; doc documents%rowtype; sum_alloc numeric := 0; entry uuid; ar uuid;
begin
  if not app.has_role(p_org, array['owner','admin','accountant','cashier','salesman']) then
    raise exception 'Not allowed'; end if;
  if p_client_uuid is not null then
    select id into pid from payments where client_uuid = p_client_uuid and org_id = p_org;
    if found then return pid; end if;                       -- duplicate retry: return original
  end if;
  insert into payments (org_id, party_id, method, amount, direction, reference, client_uuid)
  values (p_org, p_party, p_method, p_amount, p_direction, p_reference, p_client_uuid) returning id into pid;

  for al in select * from jsonb_array_elements(p_allocations) loop
    select * into doc from documents where id = (al->>'doc_id')::uuid and org_id = p_org for update;
    if not found or doc.status = 'draft' then raise exception 'Cannot allocate to this document'; end if;
    if doc.amount_paid + (al->>'amount')::numeric > doc.grand_total then
      raise exception 'Allocation exceeds outstanding on %', doc.doc_no; end if;
    insert into payment_allocations values (pid, doc.id, (al->>'amount')::numeric);
    update documents set amount_paid = amount_paid + (al->>'amount')::numeric,
      status = case when amount_paid + (al->>'amount')::numeric >= grand_total then 'paid' else 'partially_paid' end
      where id = doc.id;
    sum_alloc := sum_alloc + (al->>'amount')::numeric;
  end loop;
  if sum_alloc > p_amount then raise exception 'Allocations exceed payment amount'; end if;

  insert into journal_entries (org_id, entry_date, memo) values (p_org, current_date, 'payment ' || p_direction) returning id into entry;
  if p_direction = 'in' then
    insert into journal_lines (entry_id, org_id, account_id, debit)  values (entry, p_org, app.acct(p_org,'1000'), p_amount);
    insert into journal_lines (entry_id, org_id, account_id, party_id, credit) values (entry, p_org, app.acct(p_org,'1100'), p_party, p_amount);
  else
    insert into journal_lines (entry_id, org_id, account_id, party_id, debit) values (entry, p_org, app.acct(p_org,'2000'), p_party, p_amount);
    insert into journal_lines (entry_id, org_id, account_id, credit) values (entry, p_org, app.acct(p_org,'1000'), p_amount);
  end if;
  return pid;
end $$;

revoke execute on function public.issue_document(uuid) from public;
revoke execute on function public.record_payment(uuid,uuid,text,numeric,text,jsonb,uuid,text) from public;
grant execute on function public.issue_document(uuid) to authenticated;
grant execute on function public.record_payment(uuid,uuid,text,numeric,text,jsonb,uuid,text) to authenticated;
-- NEXT: pgTAP tests (oversell race, FEFO, expired block, immutability, RLS isolation), cancel/reverse function, COGS.
