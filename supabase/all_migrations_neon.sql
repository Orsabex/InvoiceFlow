-- InvoiceFlow for NEON: migrations 0001..0021, with auth.uid() replaced by (auth.user_id())::uuid (Neon Data API / Managed Better Auth).
-- STATUS: generated from the migrations that PASSED on real Supabase Postgres; NOT yet run on Neon. Run once on an empty Neon database.

-- ===== 0001_core.sql =====
-- InvoiceFlow core schema v0.1  (Supabase / PostgreSQL 15+)
-- STATUS: written, NOT yet executed against a database (no Postgres in authoring env).
-- Principles: every row belongs to an organization; money is numeric, never float;
-- stock and ledger are append-only; issued documents are immutable (corrections = new documents).

create schema if not exists app;

-- ───────── Tenancy ─────────
create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  country char(2) not null default 'PK',
  base_currency char(3) not null default 'PKR',
  -- feature switches: small shop sees few, distributor sees many
  modes text[] not null default '{general}',            -- general, retail, wholesale, pharmacy, hospitality
  features jsonb not null default '{}'::jsonb,           -- batch_tracking, serial_tracking, multi_warehouse, accounting...
  plan text not null default 'starter',
  status text not null default 'active' check (status in ('active','suspended','closed')),
  created_at timestamptz not null default now()
);

create table memberships (
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null,                                 -- = auth.users.id
  role text not null check (role in ('owner','admin','accountant','cashier','salesman','warehouse','viewer')),
  branch_ids uuid[],                                     -- null = all branches
  primary key (org_id, user_id)
);

create function app.my_orgs() returns setof uuid
language sql stable security definer set search_path = public as
$$ select org_id from memberships where user_id = (auth.user_id())::uuid $$;

create table branches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null, address text, tax_reg_no text
);
create table warehouses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  branch_id uuid references branches(id),
  name text not null, kind text not null default 'store' check (kind in ('store','godown','van'))
);

-- ───────── Parties ─────────
create table parties (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  kind text[] not null default '{customer}',             -- customer, supplier, salesman...
  name text not null, phone text, email text, address text,
  tax_reg_no text, credit_limit numeric(18,4) not null default 0,
  price_list text, custom jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on parties (org_id, name);

-- ───────── Products & inventory ─────────
create table products (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  sku text not null, barcode text, name text not null,
  kind text not null default 'goods' check (kind in ('goods','service','bundle')),
  base_unit text not null default 'pcs',
  track_batches boolean not null default false,          -- pharmacy/FMCG
  track_expiry boolean not null default false,
  track_serial boolean not null default false,
  sale_price numeric(18,4) not null default 0,
  purchase_price numeric(18,4) not null default 0,
  tax_rate numeric(7,4) not null default 0,
  reorder_level numeric(18,4),
  attrs jsonb not null default '{}'::jsonb,              -- industry fields (generic name, strength, size, color...)
  active boolean not null default true,
  unique (org_id, sku)
);
create index on products (org_id, barcode);

create table product_units (                              -- carton/box/strip conversions
  product_id uuid not null references products(id) on delete cascade,
  unit text not null, factor_to_base numeric(18,6) not null check (factor_to_base > 0),
  primary key (product_id, unit)
);

create table batches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  product_id uuid not null references products(id),
  batch_no text not null, mfg_date date, expiry_date date,
  cost numeric(18,4) not null default 0, mrp numeric(18,4), trade_price numeric(18,4),
  supplier_id uuid references parties(id),
  unique (org_id, product_id, batch_no)
);

-- Current quantity per (warehouse, product, batch). CHECK blocks overselling atomically.
create table stock_levels (
  org_id uuid not null, warehouse_id uuid not null references warehouses(id),
  product_id uuid not null references products(id),
  batch_id uuid references batches(id),
  qty numeric(18,4) not null default 0 check (qty >= 0),
  reserved numeric(18,4) not null default 0 check (reserved >= 0)
);
create unique index stock_levels_uq on stock_levels
  (warehouse_id, product_id, coalesce(batch_id,'00000000-0000-0000-0000-000000000000'));

-- Append-only movement ledger = source of truth for traceability.
create table stock_movements (
  id bigint generated always as identity primary key,
  org_id uuid not null references organizations(id),
  warehouse_id uuid not null references warehouses(id),
  product_id uuid not null references products(id),
  batch_id uuid references batches(id),
  qty_delta numeric(18,4) not null check (qty_delta <> 0),   -- base units, signed
  reason text not null check (reason in ('purchase','sale','return_in','return_out','transfer_in','transfer_out','adjustment','damage','opening')),
  doc_id uuid, doc_line_id uuid,
  created_by uuid, created_at timestamptz not null default now()
);
create index on stock_movements (org_id, product_id, created_at);

create function app.apply_movement() returns trigger language plpgsql as $$
begin
  insert into stock_levels (org_id, warehouse_id, product_id, batch_id, qty)
  values (new.org_id, new.warehouse_id, new.product_id, new.batch_id, new.qty_delta)
  on conflict (warehouse_id, product_id, coalesce(batch_id,'00000000-0000-0000-0000-000000000000'))
  do update set qty = stock_levels.qty + excluded.qty;   -- row lock + CHECK(qty>=0) => no race-condition oversell
  return new;
end $$;
create trigger trg_apply_movement after insert on stock_movements
  for each row execute function app.apply_movement();

-- ───────── Universal document engine ─────────
create table document_sequences (
  org_id uuid not null references organizations(id) on delete cascade,
  doc_type text not null, prefix text not null default '', next_no bigint not null default 1,
  primary key (org_id, doc_type, prefix)
);
create function app.next_doc_no(p_org uuid, p_type text, p_prefix text default '')
returns text language plpgsql as $$
declare n bigint;
begin
  insert into document_sequences (org_id, doc_type, prefix) values (p_org, p_type, p_prefix)
    on conflict do nothing;
  update document_sequences set next_no = next_no + 1
    where org_id = p_org and doc_type = p_type and prefix = p_prefix
    returning next_no - 1 into n;
  return p_prefix || lpad(n::text, 5, '0');
end $$;

create table documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  branch_id uuid references branches(id),
  doc_type text not null check (doc_type in (
    'sales_invoice','tax_invoice','pos_receipt','proforma','quotation','estimate','sales_order',
    'delivery_challan','credit_note','debit_note','sales_return','refund','advance_receipt',
    'purchase_order','grn','purchase_invoice','purchase_return','export_invoice','recurring_template','custom')),
  custom_type text,                                       -- for doc_type='custom'
  status text not null default 'draft' check (status in
    ('draft','approved','issued','sent','partially_paid','paid','overdue','cancelled','reversed','returned')),
  doc_no text, party_id uuid references parties(id),
  issue_date date, due_date date,
  currency char(3) not null default 'PKR', fx_rate numeric(18,8) not null default 1,
  subtotal numeric(18,4) not null default 0, discount_total numeric(18,4) not null default 0,
  tax_total numeric(18,4) not null default 0, grand_total numeric(18,4) not null default 0,
  amount_paid numeric(18,4) not null default 0,
  related_doc_id uuid references documents(id),           -- credit note -> invoice, etc.
  revision int not null default 1,
  fields jsonb not null default '{}'::jsonb,              -- custom/industry header fields
  template_id uuid, notes text,
  created_by uuid, created_at timestamptz not null default now(),
  unique (org_id, doc_type, doc_no)
);
create index on documents (org_id, doc_type, issue_date);
create index on documents (org_id, party_id);

create table document_lines (
  id uuid primary key default gen_random_uuid(),
  doc_id uuid not null references documents(id) on delete cascade,
  org_id uuid not null,
  line_no int not null,
  product_id uuid references products(id), description text not null,
  qty numeric(18,4) not null, unit text, qty_base numeric(18,4),
  unit_price numeric(18,4) not null,
  discount_pct numeric(7,4) not null default 0, discount_amt numeric(18,4) not null default 0,
  tax_rate numeric(7,4) not null default 0, tax_amt numeric(18,4) not null default 0,
  line_total numeric(18,4) not null,
  warehouse_id uuid references warehouses(id), batch_id uuid references batches(id),
  attrs jsonb not null default '{}'::jsonb
);

-- Finalized documents are immutable; fixes happen via credit/debit notes or new revisions.
create function app.guard_issued() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Issued documents cannot be deleted; cancel or reverse instead'; end if;
    return old;
  end if;
  if old.status <> 'draft' and (
       new.doc_no is distinct from old.doc_no or new.party_id is distinct from old.party_id
    or new.grand_total <> old.grand_total or new.subtotal <> old.subtotal
    or new.tax_total <> old.tax_total or new.issue_date is distinct from old.issue_date
    or new.doc_type <> old.doc_type) then
    raise exception 'Issued document % is immutable; create a credit/debit note', old.doc_no;
  end if;
  return new;
end $$;
create trigger trg_guard_issued before update or delete on documents
  for each row execute function app.guard_issued();

create function app.guard_lines() returns trigger language plpgsql as $$
declare s text;
begin
  select status into s from documents where id = coalesce(new.doc_id, old.doc_id);
  if s is not null and s <> 'draft' then raise exception 'Lines of a non-draft document are locked'; end if;
  return coalesce(new, old);
end $$;
create trigger trg_guard_lines before insert or update or delete on document_lines
  for each row execute function app.guard_lines();

-- Audit trail (append-only)
create table audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null, user_id uuid, entity text not null, entity_id uuid,
  action text not null, before jsonb, after jsonb, reason text,
  at timestamptz not null default now()
);
create function app.audit_documents() returns trigger language plpgsql as $$
begin
  insert into audit_log (org_id, user_id, entity, entity_id, action, before, after)
  values (coalesce(new.org_id, old.org_id), (auth.user_id())::uuid, 'document', coalesce(new.id, old.id), tg_op,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
create trigger trg_audit_documents after insert or update or delete on documents
  for each row execute function app.audit_documents();

-- ───────── Payments ─────────
create table payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  party_id uuid references parties(id), method text not null,   -- cash, bank, card, jazzcash...
  amount numeric(18,4) not null check (amount > 0), paid_at timestamptz not null default now(),
  direction text not null check (direction in ('in','out')), reference text,
  client_uuid uuid unique                                        -- idempotency key for offline sync
);
create table payment_allocations (
  payment_id uuid not null references payments(id) on delete cascade,
  doc_id uuid not null references documents(id),
  amount numeric(18,4) not null check (amount > 0), primary key (payment_id, doc_id)
);

-- ───────── Double-entry ledger ─────────
create table accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  code text not null, name text not null,
  type text not null check (type in ('asset','liability','equity','income','expense')),
  unique (org_id, code)
);
create table journal_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  entry_date date not null, memo text, doc_id uuid references documents(id),
  posted_at timestamptz not null default now()
);
create table journal_lines (
  id bigint generated always as identity primary key,
  entry_id uuid not null references journal_entries(id) on delete cascade,
  org_id uuid not null, account_id uuid not null references accounts(id),
  party_id uuid references parties(id),
  debit numeric(18,4) not null default 0 check (debit >= 0),
  credit numeric(18,4) not null default 0 check (credit >= 0),
  check ((debit = 0) <> (credit = 0))
);
create function app.check_balanced() returns trigger language plpgsql as $$
declare d numeric; c numeric;
begin
  select coalesce(sum(debit),0), coalesce(sum(credit),0) into d, c
    from journal_lines where entry_id = new.entry_id;
  if d <> c then raise exception 'Journal entry % unbalanced (% vs %)', new.entry_id, d, c; end if;
  return null;
end $$;
create constraint trigger trg_balanced after insert on journal_lines
  deferrable initially deferred for each row execute function app.check_balanced();

-- ───────── Row-level security (tenant isolation) ─────────
do $$
declare t text;
begin
  foreach t in array array['branches','warehouses','parties','products','batches','stock_levels',
    'stock_movements','document_sequences','documents','document_lines','audit_log','payments',
    'accounts','journal_entries','journal_lines'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (org_id in (select app.my_orgs())) with check (org_id in (select app.my_orgs()))', t);
  end loop;
end $$;
alter table organizations enable row level security;
create policy org_member on organizations using (id in (select app.my_orgs()));
alter table memberships enable row level security;
create policy own_membership on memberships using (user_id = (auth.user_id())::uuid);
-- TODO next migration: role-based write policies, FEFO allocation function, posting functions
-- (document issue -> stock_movements + journal_entries in one transaction), offline-sync RPC.

-- ===== 0002_posting_and_permissions.sql =====
-- InvoiceFlow 0002: permissions, FEFO, posting (stock + ledger), payments
-- STATUS: written, NOT executed against a database (no Postgres in authoring env).
-- Known scope limits: no COGS posting yet, no per-line tax rounding rules, no FBR hooks.

-- ───────── Role helper ─────────
create or replace function app.has_role(p_org uuid, p_roles text[]) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from memberships
                  where org_id = p_org and user_id = (auth.user_id())::uuid and role = any(p_roles)) $$;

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
                      case d.doc_type when 'purchase_return' then 'return_out' else 'sale' end, d.id, l.id, (auth.user_id())::uuid);
            end loop;
          else
            if l.batch_id is not null then
              select * into b from batches where id = l.batch_id;
              if b.expiry_date is not null and b.expiry_date < current_date and d.doc_type <> 'purchase_return' then
                raise exception 'Batch % is expired and cannot be sold', b.batch_no; end if;
            end if;
            insert into stock_movements (org_id, warehouse_id, product_id, batch_id, qty_delta, reason, doc_id, doc_line_id, created_by)
            values (d.org_id, l.warehouse_id, l.product_id, l.batch_id, -qb,
                    case d.doc_type when 'purchase_return' then 'return_out' else 'sale' end, d.id, l.id, (auth.user_id())::uuid);
          end if;
        else
          if prod.track_batches and l.batch_id is null then
            raise exception 'Line % (%): batch is required for batch-tracked product', l.line_no, prod.name; end if;
          insert into stock_movements (org_id, warehouse_id, product_id, batch_id, qty_delta, reason, doc_id, doc_line_id, created_by)
          values (d.org_id, l.warehouse_id, l.product_id, l.batch_id, qb,
                  case d.doc_type when 'sales_return' then 'return_in' else 'purchase' end, d.id, l.id, (auth.user_id())::uuid);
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

-- ===== 0003_onboarding.sql =====
-- InvoiceFlow 0003: onboarding. STATUS: written, NOT executed.
-- A new user has no org and clients cannot insert organizations (no write policy), so onboarding is a function.
create or replace function public.create_organization(p_name text, p_modes text[] default '{general}')
returns uuid language plpgsql security definer set search_path = public as $$
declare oid uuid; bid uuid;
begin
  if (auth.user_id())::uuid is null then raise exception 'Not signed in'; end if;
  if coalesce(trim(p_name),'') = '' then raise exception 'Business name required'; end if;
  insert into organizations (name, modes) values (trim(p_name), p_modes) returning id into oid;
  insert into memberships (org_id, user_id, role) values (oid, (auth.user_id())::uuid, 'owner');
  insert into branches (org_id, name) values (oid, 'Main branch') returning id into bid;
  insert into warehouses (org_id, branch_id, name) values (oid, bid, 'Main store');
  perform app.seed_accounts(oid);
  return oid;
end $$;
revoke execute on function public.create_organization(text, text[]) from public;
grant execute on function public.create_organization(text, text[]) to authenticated;

-- ===== 0004_stock_receiving_and_tenant_guards.sql =====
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
  values (p_org, p_warehouse, p_product, bid, p_qty, p_reason, (auth.user_id())::uuid);
end $$;
revoke execute on function public.receive_stock(uuid,uuid,uuid,numeric,text,date,numeric,numeric,text) from public;
grant execute on function public.receive_stock(uuid,uuid,uuid,numeric,text,date,numeric,numeric,text) to authenticated;

-- ===== 0005_settings_and_payment_guards.sql =====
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

-- ===== 0006_cancel_document.sql =====
-- InvoiceFlow 0006. STATUS: written, NOT executed.
-- Cancelling keeps the original document and its number (gapless), records who/when/why, and posts
-- compensating stock movements and a mirrored journal entry. Nothing is deleted or edited in place.
-- COMPLIANCE NOTE: generic internal cancellation only. Legal correction/cancellation rules for electronic tax
-- invoices (e.g. FBR) are NOT researched or implemented; revisit before any tax-authority integration.
alter table documents
  add column if not exists cancel_reason text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid;

create or replace function public.cancel_document(p_doc uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare d documents%rowtype; m record; e record; ne uuid;
begin
  select * into d from documents where id = p_doc for update;
  if not found then raise exception 'Document not found'; end if;
  if not app.has_role(d.org_id, array['owner','admin','accountant']) then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'A cancellation reason is required'; end if;
  if d.status not in ('issued','sent','overdue') then
    raise exception 'Only unpaid issued documents can be cancelled (current status: %)', d.status; end if;
  if d.amount_paid <> 0 then raise exception 'Document has payments; reverse them first'; end if;

  begin
    for m in select * from stock_movements where doc_id = d.id order by id loop
      insert into stock_movements (org_id, warehouse_id, product_id, batch_id, qty_delta, reason, doc_id, doc_line_id, created_by)
      values (m.org_id, m.warehouse_id, m.product_id, m.batch_id, -m.qty_delta,
              case when m.qty_delta < 0 then 'return_in' else 'return_out' end, d.id, m.doc_line_id, (auth.user_id())::uuid);
    end loop;
  exception when check_violation then
    raise exception 'Cannot cancel: stock received on this document has already been used';
  end;

  for e in select id from journal_entries where doc_id = d.id and memo not like 'reversal of%' loop
    insert into journal_entries (org_id, entry_date, memo, doc_id)
    values (d.org_id, current_date, 'reversal of ' || coalesce(d.doc_no, ''), d.id) returning id into ne;
    insert into journal_lines (entry_id, org_id, account_id, party_id, debit, credit)
      select ne, org_id, account_id, party_id, credit, debit from journal_lines where entry_id = e.id;
  end loop;

  update documents set status = 'cancelled', cancel_reason = trim(p_reason),
         cancelled_at = now(), cancelled_by = (auth.user_id())::uuid where id = d.id;   -- audit trigger records before/after
end $$;
revoke execute on function public.cancel_document(uuid, text) from public;
grant execute on function public.cancel_document(uuid, text) to authenticated;

-- Fix: payments could previously be allocated to cancelled (or any non-open) documents.
create or replace function app.check_alloc_direction() returns trigger
language plpgsql security definer set search_path = public as $$
declare dir text; dt text; po uuid; dorg uuid; ds text;
begin
  select direction, org_id into dir, po from payments where id = new.payment_id;
  select doc_type, org_id, status into dt, dorg, ds from documents where id = new.doc_id;
  if po is distinct from dorg then raise exception 'Payment and document belong to different organizations'; end if;
  if dir = 'in'  and dt not in ('sales_invoice','tax_invoice','pos_receipt','export_invoice','debit_note','advance_receipt') then
    raise exception 'A received payment cannot be allocated to a % document', dt; end if;
  if dir = 'out' and dt not in ('purchase_invoice','credit_note') then
    raise exception 'A paid-out payment cannot be allocated to a % document', dt; end if;
  if ds not in ('issued','sent','partially_paid','overdue') then
    raise exception 'Cannot allocate a payment to a % document', ds; end if;
  return new;
end $$;

-- ===== 0007_tax_guard_and_compliance_records.sql =====
-- InvoiceFlow 0007. STATUS: written, NOT executed.
-- Driven by RESEARCH.md: (1) invoices submitted to a tax authority must not be cancelled by our internal cancel;
-- (2) generic licence / qualified-person records. Legal forms are NOT hard-coded: types are free text and every
-- rule is a configurable warning, because rules differ by province and category (see RESEARCH.md section 2).

alter table documents
  add column if not exists tax_irn text,              -- invoice reference number returned by a tax authority/integrator
  add column if not exists tax_submitted_at timestamptz;

create or replace function app.guard_tax_submitted() returns trigger language plpgsql as $$
begin
  if old.tax_irn is not null and new.tax_irn is distinct from old.tax_irn then
    raise exception 'Tax reference is immutable once set'; end if;
  if old.tax_irn is not null and new.status in ('cancelled','reversed') and new.status is distinct from old.status then
    raise exception 'Document % was submitted to the tax authority (ref %). Cancel or amend it through the tax authority process, not here.',
      old.doc_no, old.tax_irn; end if;
  return new;
end $$;
create trigger trg_guard_tax_submitted before update on documents
  for each row execute function app.guard_tax_submitted();

-- Premises licences (e.g. drug sale licence). Self-recorded: verification here is the owner's attestation, NOT an authority check.
create table premises_licences (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  branch_id uuid references branches(id),
  licence_type text not null,                 -- free text, e.g. 'retail pharmacy', 'medical store', 'wholesale'
  licence_no text not null, issuing_authority text, province text,
  issued_on date, expires_on date,
  status text not null default 'unverified' check (status in ('unverified','active','expired','suspended','revoked')),
  document_path text, notes text, verified_by uuid, verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, licence_type, licence_no)
);
-- Pharmacist / qualified person records. Council + category are free text (provincial differences).
create table qualified_persons (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  premises_licence_id uuid references premises_licences(id),
  full_name text not null, council text, registration_no text not null, registration_category text,
  valid_until date,
  verification_status text not null default 'unverified' check (verification_status in ('unverified','verified','rejected')),
  verified_by uuid, verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, council, registration_no)
);

create or replace function app.check_compliance_tenant() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'premises_licences' and new.branch_id is not null
     and not exists (select 1 from branches where id = new.branch_id and org_id = new.org_id) then
    raise exception 'Branch belongs to another organization'; end if;
  if tg_table_name = 'qualified_persons' and new.premises_licence_id is not null
     and not exists (select 1 from premises_licences where id = new.premises_licence_id and org_id = new.org_id) then
    raise exception 'Licence belongs to another organization'; end if;
  return new;
end $$;
create trigger trg_lic_tenant before insert or update on premises_licences for each row execute function app.check_compliance_tenant();
create trigger trg_qp_tenant  before insert or update on qualified_persons for each row execute function app.check_compliance_tenant();

alter table premises_licences enable row level security;
alter table qualified_persons enable row level security;
create policy member_read on premises_licences for select using (org_id in (select app.my_orgs()));
create policy member_read on qualified_persons for select using (org_id in (select app.my_orgs()));
create policy admin_write on premises_licences for all
  using (app.has_role(org_id, array['owner','admin'])) with check (app.has_role(org_id, array['owner','admin']));
create policy admin_write on qualified_persons for all
  using (app.has_role(org_id, array['owner','admin'])) with check (app.has_role(org_id, array['owner','admin']));

-- Configurable warnings: expired or expiring within 60 days. Warnings only; never a hard legal block.
create view compliance_alerts with (security_invoker = true) as
  select org_id, 'licence'::text as kind, id, licence_no as ref, licence_type as label, expires_on as due_on,
         case when expires_on < current_date then 'expired' else 'expiring_soon' end as alert
  from premises_licences where expires_on is not null and expires_on <= current_date + 60 and status <> 'revoked'
  union all
  select org_id, 'qualified_person', id, registration_no, full_name, valid_until,
         case when valid_until < current_date then 'expired' else 'expiring_soon' end
  from qualified_persons where valid_until is not null and valid_until <= current_date + 60;

-- ===== 0008_offline_sync.sql =====
-- InvoiceFlow 0008: offline invoicing support. STATUS: written, NOT executed (no Postgres available to the author).
-- Model: each device gets a server-registered code (D1, D2...). Offline, the device numbers invoices INV-<code>-<n> itself,
-- so the number on the printed invoice is FINAL. On reconnect the device calls sync_offline_document(), which is idempotent
-- (client_uuid). If stock no longer covers the sale, the invoice was already handed to the customer, so it is NOT rejected:
-- it is kept as a numbered DRAFT plus a sync_conflicts row for the owner to resolve. Nothing is silently dropped or altered.
-- LEGAL NOTE: offline invoices cannot carry a real-time tax-authority reference (see RESEARCH.md s.1); not handled here.

create table devices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null, label text, code text not null,
  created_at timestamptz not null default now(),
  unique (org_id, code)
);
create table sync_conflicts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  doc_id uuid references documents(id), client_uuid uuid, doc_no text,
  reason text not null, created_at timestamptz not null default now(), resolved_at timestamptz
);
alter table documents add column if not exists client_uuid uuid;
create unique index if not exists documents_client_uuid_uq on documents (org_id, client_uuid) where client_uuid is not null;

alter table devices enable row level security;
alter table sync_conflicts enable row level security;
create policy member_read on devices for select using (org_id in (select app.my_orgs()));
create policy member_read on sync_conflicts for select using (org_id in (select app.my_orgs()));
create policy admin_resolve on sync_conflicts for update
  using (app.has_role(org_id, array['owner','admin'])) with check (app.has_role(org_id, array['owner','admin']));

create or replace function public.register_device(p_org uuid, p_label text default null) returns text
language plpgsql security definer set search_path = public as $$
declare n int; c text;
begin
  if not app.has_role(p_org, array['owner','admin','accountant','cashier','salesman']) then raise exception 'Not allowed'; end if;
  perform pg_advisory_xact_lock(hashtext(p_org::text));
  select count(*) + 1 into n from devices where org_id = p_org;
  if n > 200 then raise exception 'Device limit reached'; end if;
  c := 'D' || n;
  insert into devices (org_id, user_id, label, code) values (p_org, (auth.user_id())::uuid, p_label, c);
  return c;
end $$;

create or replace function public.sync_offline_document(p_org uuid, p_client_uuid uuid, p_device_code text, p_doc jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare ex documents%rowtype; did uuid; ln jsonb; n int := 0; no text := p_doc->>'doc_no'; rsn text;
begin
  if not app.has_role(p_org, array['owner','admin','accountant','cashier','salesman']) then raise exception 'Not allowed'; end if;

  select * into ex from documents where org_id = p_org and client_uuid = p_client_uuid;
  if found then                                              -- replay of an earlier attempt: never post twice
    return jsonb_build_object('status', case when ex.status = 'draft' then 'conflict' else 'duplicate' end, 'doc_id', ex.id, 'doc_no', ex.doc_no);
  end if;

  if not exists (select 1 from devices where org_id = p_org and code = p_device_code) then raise exception 'Unknown device'; end if;
  if no is null or no !~ ('^INV-' || p_device_code || '-[0-9]{5,}$') then
    raise exception 'Document number does not belong to this device'; end if;
  if coalesce(p_doc->>'doc_type', 'sales_invoice') <> 'sales_invoice' then raise exception 'Only sales invoices can be synced offline'; end if;

  insert into documents (org_id, doc_type, status, doc_no, party_id, issue_date, currency, subtotal, discount_total, tax_total, grand_total, client_uuid, created_by)
  values (p_org, 'sales_invoice', 'draft', no, nullif(p_doc->>'party_id','')::uuid, (p_doc->>'issue_date')::date,
          coalesce(p_doc->>'currency','PKR'), (p_doc->>'subtotal')::numeric, (p_doc->>'discount_total')::numeric,
          (p_doc->>'tax_total')::numeric, (p_doc->>'grand_total')::numeric, p_client_uuid, (auth.user_id())::uuid)
  returning id into did;

  for ln in select * from jsonb_array_elements(p_doc->'lines') loop
    n := n + 1;
    insert into document_lines (doc_id, org_id, line_no, product_id, description, qty, unit_price, discount_pct, discount_amt, tax_rate, tax_amt, line_total, warehouse_id, batch_id)
    values (did, p_org, n, nullif(ln->>'product_id','')::uuid, ln->>'description', (ln->>'qty')::numeric, (ln->>'unit_price')::numeric,
            coalesce((ln->>'discount_pct')::numeric,0), coalesce((ln->>'discount_amt')::numeric,0), coalesce((ln->>'tax_rate')::numeric,0),
            coalesce((ln->>'tax_amt')::numeric,0), (ln->>'line_total')::numeric, nullif(ln->>'warehouse_id','')::uuid, nullif(ln->>'batch_id','')::uuid);
  end loop;

  begin
    perform public.issue_document(did);                      -- keeps the preset doc_no; rolls back its own stock/ledger work on failure
  exception when others then
    rsn := sqlerrm;
    insert into sync_conflicts (org_id, doc_id, client_uuid, doc_no, reason) values (p_org, did, p_client_uuid, no, rsn);
    return jsonb_build_object('status', 'conflict', 'doc_id', did, 'doc_no', no, 'reason', rsn);
  end;
  return jsonb_build_object('status', 'issued', 'doc_id', did, 'doc_no', no);
end $$;

revoke execute on function public.register_device(uuid, text) from public;
revoke execute on function public.sync_offline_document(uuid, uuid, text, jsonb) from public;
grant execute on function public.register_device(uuid, text) to authenticated;
grant execute on function public.sync_offline_document(uuid, uuid, text, jsonb) to authenticated;

-- ===== 0009_onboarding_state.sql =====
-- InvoiceFlow 0009: ACCOUNT-level onboarding state. STATUS: written, NOT executed.
-- A device-local "first launch" flag must never decide onboarding: after reinstall / new phone / logout-login the client
-- asks the server (keyed by user, not device). Local progress exists only for the pre-signup (anonymous) phase and is migrated once.
create table onboarding_state (
  user_id uuid not null,                                  -- = auth.users.id
  flow text not null default 'main',
  flow_version int not null default 1,
  status text not null default 'in_progress' check (status in ('in_progress','completed','skipped')),
  step text,
  answers jsonb not null default '{}'::jsonb,
  first_value_at timestamptz,                             -- the real activation moment (e.g. first invoice issued), not "onboarding finished"
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, flow)
);
alter table onboarding_state enable row level security;
create policy own_rows on onboarding_state for all using (user_id = (auth.user_id())::uuid) with check (user_id = (auth.user_id())::uuid);
create or replace function app.touch_onboarding() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger trg_touch_onboarding before update on onboarding_state for each row execute function app.touch_onboarding();

-- ===== 0010_org_settings.sql =====
-- InvoiceFlow 0010: company-level settings (default paper). STATUS: written, NOT executed.
-- Device-level paper choice stays on the device (each phone can have a different printer); this is the COMPANY default.
alter table organizations add column if not exists settings jsonb not null default '{}'::jsonb;

create or replace function public.update_org_settings(p_org uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k text; v text;
begin
  if not app.has_role(p_org, array['owner','admin']) then raise exception 'Not allowed'; end if;
  for k in select jsonb_object_keys(p_settings) loop
    if k <> 'default_paper' then raise exception 'Unknown setting: %', k; end if;
  end loop;
  if p_settings ? 'default_paper' then
    v := p_settings->>'default_paper';
    if v is null or v !~ '^(a4|a5|roll:[0-9]{2,3})$' then raise exception 'Invalid paper size'; end if;
    if v like 'roll:%' and (substr(v, 6)::int < 30 or substr(v, 6)::int > 210) then raise exception 'Roll width must be between 30 and 210 mm'; end if;
    update organizations set settings = settings || jsonb_build_object('default_paper', v) where id = p_org;
  end if;
end $$;
revoke execute on function public.update_org_settings(uuid, jsonb) from public;
grant execute on function public.update_org_settings(uuid, jsonb) to authenticated;

-- ===== 0011_plans_entitlements.sql =====
-- InvoiceFlow 0011: plans + SERVER-SIDE entitlements. STATUS: written, NOT executed (no Postgres available to the author).
-- Principles: (1) limits are DATA in `plans`, editable by the platform owner; the seed numbers are PLACEHOLDERS, not final pricing.
-- (2) enforcement is in the database (triggers), never only in the UI. (3) Work never stops: offline invoicing is on in EVERY plan, and an
-- invoice that was already issued offline (and handed to a customer) is NEVER rejected because of a quota; it is accepted, flagged
-- `over_plan_limit`, and further NEW issuing is blocked until upgrade / next period. Reading, printing and exporting are never blocked.

create table plans (
  code text primary key, name text not null, rank int not null,
  limits jsonb not null default '{}'::jsonb,              -- key absent or null = unlimited
  features jsonb not null default '{}'::jsonb,
  price_monthly_minor int,                                 -- null = not announced
  is_placeholder boolean not null default true
);
create table subscriptions (
  org_id uuid primary key references organizations(id) on delete cascade,
  plan_code text not null references plans(code),
  status text not null default 'active' check (status in ('trialing','active','past_due','canceled','expired')),
  current_period_start date, current_period_end date, created_at timestamptz not null default now()
);
create table usage_counters (
  org_id uuid not null references organizations(id) on delete cascade,
  period date not null, metric text not null, used int not null default 0,
  primary key (org_id, period, metric)
);
alter table plans enable row level security; alter table subscriptions enable row level security; alter table usage_counters enable row level security;
create policy plans_read on plans for select to authenticated using (true);
create policy sub_read on subscriptions for select using (org_id in (select app.my_orgs()));
create policy usage_read on usage_counters for select using (org_id in (select app.my_orgs()));
-- no write policies: subscriptions/plans/usage change only through the platform-owner tooling (service role) and triggers.

insert into plans (code, name, rank, limits, features) values
 ('free',      'Free',      1, '{"invoices_per_month":30,  "users":1,  "warehouses":1,  "devices":2}',
                               '{"offline":true,"batch_tracking":true,"multi_warehouse":false,"accounting":false,"api":false,"audit_export":false}'),
 ('plus',      'Plus',      2, '{"invoices_per_month":500, "users":3,  "warehouses":2,  "devices":5}',
                               '{"offline":true,"batch_tracking":true,"multi_warehouse":true,"accounting":false,"api":false,"audit_export":false}'),
 ('premium',   'Premium',   3, '{"invoices_per_month":3000,"users":10, "warehouses":5,  "devices":20}',
                               '{"offline":true,"batch_tracking":true,"multi_warehouse":true,"accounting":true,"api":false,"audit_export":true}'),
 ('franchise', 'Franchise', 4, '{"invoices_per_month":null,"users":50, "warehouses":25, "devices":100}',
                               '{"offline":true,"batch_tracking":true,"multi_warehouse":true,"accounting":true,"api":true,"audit_export":true}'),
 ('ultra',     'Ultra',     5, '{}',
                               '{"offline":true,"batch_tracking":true,"multi_warehouse":true,"accounting":true,"api":true,"audit_export":true}')
on conflict (code) do nothing;

create or replace function app.plan_of(p_org uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select plan_code from subscriptions where org_id = p_org and status in ('trialing','active','past_due')), 'free') $$;
create or replace function app.limit_for(p_org uuid, p_key text) returns int language sql stable security definer set search_path = public as $$
  select (limits->>p_key)::int from plans where code = app.plan_of(p_org) $$;
create or replace function app.feature_on(p_org uuid, p_key text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((features->>p_key)::boolean, false) from plans where code = app.plan_of(p_org) $$;

-- Monthly invoice quota, enforced at the moment a draft becomes an issued sales document.
create or replace function app.enforce_invoice_quota() returns trigger language plpgsql security definer set search_path = public as $$
declare lim int; n int; per date := date_trunc('month', current_date)::date;
        offline boolean := coalesce(current_setting('app.offline_sync', true), 'off') = 'on';
begin
  if old.status = 'draft' and new.status = 'issued' and new.doc_type in ('sales_invoice','tax_invoice','pos_receipt','export_invoice') then
    lim := app.limit_for(new.org_id, 'invoices_per_month');
    insert into usage_counters (org_id, period, metric, used) values (new.org_id, per, 'invoices', 0) on conflict do nothing;
    update usage_counters set used = used + 1 where org_id = new.org_id and period = per and metric = 'invoices' returning used into n;
    if lim is not null and n > lim then
      if not offline then
        raise exception 'Plan limit reached: % invoices per month. Upgrade your plan to keep issuing.', lim;
      end if;
      new.fields := coalesce(new.fields, '{}'::jsonb) || '{"over_plan_limit": true}'::jsonb;   -- already handed to a customer: accept, flag
    end if;
  end if;
  return new;
end $$;
create trigger trg_enforce_quota before update on documents for each row execute function app.enforce_invoice_quota();

create or replace function app.enforce_count_limit() returns trigger language plpgsql security definer set search_path = public as $$
declare lim int; n int; key text := tg_argv[0];
begin
  lim := app.limit_for(new.org_id, key);
  if lim is null then return new; end if;
  execute format('select count(*) from %I where org_id = $1', tg_table_name) into n using new.org_id;
  if n >= lim then raise exception 'Plan limit reached: % % allowed on your plan. Upgrade to add more.', lim, key; end if;
  return new;
end $$;
create trigger trg_limit_users      before insert on memberships for each row execute function app.enforce_count_limit('users');
create trigger trg_limit_warehouses before insert on warehouses  for each row execute function app.enforce_count_limit('warehouses');
create trigger trg_limit_devices    before insert on devices     for each row execute function app.enforce_count_limit('devices');

create or replace function app.enforce_product_features() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.track_batches and (tg_op = 'INSERT' or old.track_batches is distinct from new.track_batches) and not app.feature_on(new.org_id, 'batch_tracking') then
    raise exception 'Batch tracking is not included in your plan.'; end if;
  return new;
end $$;
create trigger trg_product_features before insert or update on products for each row execute function app.enforce_product_features();

create or replace function public.get_entitlements(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p plans%rowtype; v_used int; per date := date_trunc('month', current_date)::date;
begin
  if not exists (select 1 from memberships where org_id = p_org and user_id = (auth.user_id())::uuid) then raise exception 'Not allowed'; end if;
  select * into p from plans where code = app.plan_of(p_org);
  select coalesce(max(used), 0) into v_used from usage_counters where org_id = p_org and period = per and metric = 'invoices';
  return jsonb_build_object('plan_code', p.code, 'plan_name', p.name, 'placeholder', p.is_placeholder, 'limits', p.limits, 'features', p.features,
    'usage', jsonb_build_object('invoices', v_used, 'period_start', per, 'period_end', (per + interval '1 month')::date));
end $$;
revoke execute on function public.get_entitlements(uuid) from public;
grant execute on function public.get_entitlements(uuid) to authenticated;

-- Offline sync: identical to 0008 except it tells the quota trigger this is an already-delivered offline invoice (accept + flag, never reject).
create or replace function public.sync_offline_document(p_org uuid, p_client_uuid uuid, p_device_code text, p_doc jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare ex documents%rowtype; did uuid; ln jsonb; n int := 0; no text := p_doc->>'doc_no'; rsn text;
begin
  if not app.has_role(p_org, array['owner','admin','accountant','cashier','salesman']) then raise exception 'Not allowed'; end if;
  select * into ex from documents where org_id = p_org and client_uuid = p_client_uuid;
  if found then
    return jsonb_build_object('status', case when ex.status = 'draft' then 'conflict' else 'duplicate' end, 'doc_id', ex.id, 'doc_no', ex.doc_no);
  end if;
  if not exists (select 1 from devices where org_id = p_org and code = p_device_code) then raise exception 'Unknown device'; end if;
  if no is null or no !~ ('^INV-' || p_device_code || '-[0-9]{5,}$') then raise exception 'Document number does not belong to this device'; end if;
  if coalesce(p_doc->>'doc_type', 'sales_invoice') <> 'sales_invoice' then raise exception 'Only sales invoices can be synced offline'; end if;
  insert into documents (org_id, doc_type, status, doc_no, party_id, issue_date, currency, subtotal, discount_total, tax_total, grand_total, client_uuid, created_by)
  values (p_org, 'sales_invoice', 'draft', no, nullif(p_doc->>'party_id','')::uuid, (p_doc->>'issue_date')::date,
          coalesce(p_doc->>'currency','PKR'), (p_doc->>'subtotal')::numeric, (p_doc->>'discount_total')::numeric,
          (p_doc->>'tax_total')::numeric, (p_doc->>'grand_total')::numeric, p_client_uuid, (auth.user_id())::uuid)
  returning id into did;
  for ln in select * from jsonb_array_elements(p_doc->'lines') loop
    n := n + 1;
    insert into document_lines (doc_id, org_id, line_no, product_id, description, qty, unit_price, discount_pct, discount_amt, tax_rate, tax_amt, line_total, warehouse_id, batch_id)
    values (did, p_org, n, nullif(ln->>'product_id','')::uuid, ln->>'description', (ln->>'qty')::numeric, (ln->>'unit_price')::numeric,
            coalesce((ln->>'discount_pct')::numeric,0), coalesce((ln->>'discount_amt')::numeric,0), coalesce((ln->>'tax_rate')::numeric,0),
            coalesce((ln->>'tax_amt')::numeric,0), (ln->>'line_total')::numeric, nullif(ln->>'warehouse_id','')::uuid, nullif(ln->>'batch_id','')::uuid);
  end loop;
  begin
    perform set_config('app.offline_sync', 'on', true);
    perform public.issue_document(did);
    perform set_config('app.offline_sync', 'off', true);
  exception when others then
    perform set_config('app.offline_sync', 'off', true);
    rsn := sqlerrm;
    insert into sync_conflicts (org_id, doc_id, client_uuid, doc_no, reason) values (p_org, did, p_client_uuid, no, rsn);
    return jsonb_build_object('status', 'conflict', 'doc_id', did, 'doc_no', no, 'reason', rsn);
  end;
  return jsonb_build_object('status', 'issued', 'doc_id', did, 'doc_no', no);
end $$;

-- ===== 0012_platform_admin.sql =====
-- InvoiceFlow 0012: platform-owner administration. STATUS: written, NOT executed (no Postgres available to the author).
-- Design: platform admins are rows in platform_admins (added by SQL by the owner; there is NO self-promotion path).
-- They get NO access to customer business data: RLS on every business table only admits org members, and admin functions return
-- ONLY account-level summaries (name, plan, counts). Every admin action needs a reason and is written to platform_audit.
-- Suspension blocks NEW issuing only; viewing/printing/exporting stay available, and offline invoices already handed to customers
-- are still accepted on sync (same principle as plan limits).

create table platform_admins (user_id uuid primary key, created_at timestamptz not null default now());
create table platform_audit (
  id bigint generated always as identity primary key,
  admin_id uuid not null, org_id uuid, action text not null, detail jsonb not null default '{}'::jsonb,
  reason text not null, at timestamptz not null default now()
);
alter table platform_admins enable row level security;     -- no policies: unreadable/unwritable by clients
alter table platform_audit  enable row level security;     -- no policies: only the functions below touch it

create or replace function app.is_platform_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = (auth.user_id())::uuid) $$;
create or replace function public.am_i_platform_admin() returns boolean language sql stable security definer set search_path = public as $$
  select app.is_platform_admin() $$;

create or replace function public.admin_list_orgs()
returns table (r_org_id uuid, r_name text, r_status text, r_plan text, r_sub_status text, r_invoices int, r_users int, r_devices int, r_created timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.is_platform_admin() then raise exception 'Not allowed'; end if;
  return query
    select o.id, o.name, o.status, app.plan_of(o.id), s.status,
           coalesce((select u.used from usage_counters u where u.org_id = o.id and u.period = date_trunc('month', current_date)::date and u.metric = 'invoices'), 0),
           (select count(*)::int from memberships m where m.org_id = o.id),
           (select count(*)::int from devices d where d.org_id = o.id),
           o.created_at
    from organizations o left join subscriptions s on s.org_id = o.id
    order by o.created_at desc limit 500;
end $$;

create or replace function public.admin_set_plan(p_org uuid, p_plan text, p_status text, p_period_end date, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_admin() then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required'; end if;
  if not exists (select 1 from plans where code = p_plan) then raise exception 'Unknown plan'; end if;
  if p_status not in ('trialing','active','past_due','canceled','expired') then raise exception 'Invalid subscription status'; end if;
  if not exists (select 1 from organizations where id = p_org) then raise exception 'Organization not found'; end if;
  insert into subscriptions (org_id, plan_code, status, current_period_start, current_period_end)
    values (p_org, p_plan, p_status, current_date, p_period_end)
    on conflict (org_id) do update set plan_code = excluded.plan_code, status = excluded.status,
      current_period_start = excluded.current_period_start, current_period_end = excluded.current_period_end;
  insert into platform_audit (admin_id, org_id, action, detail, reason)
    values ((auth.user_id())::uuid, p_org, 'set_plan', jsonb_build_object('plan', p_plan, 'status', p_status, 'period_end', p_period_end), trim(p_reason));
end $$;

create or replace function public.admin_set_org_status(p_org uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app.is_platform_admin() then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required'; end if;
  if p_status not in ('active','suspended') then raise exception 'Invalid account status'; end if;
  update organizations set status = p_status where id = p_org;
  if not found then raise exception 'Organization not found'; end if;
  insert into platform_audit (admin_id, org_id, action, detail, reason)
    values ((auth.user_id())::uuid, p_org, case when p_status = 'suspended' then 'suspend' else 'reactivate' end, '{}'::jsonb, trim(p_reason));
end $$;

create or replace function public.admin_audit() returns table (r_at timestamptz, r_org_id uuid, r_action text, r_detail jsonb, r_reason text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.is_platform_admin() then raise exception 'Not allowed'; end if;
  return query select a.at, a.org_id, a.action, a.detail, a.reason from platform_audit a order by a.id desc limit 50;
end $$;

-- Suspended accounts cannot issue NEW documents; offline invoices already delivered are still accepted (flag from sync_offline_document).
create or replace function app.enforce_org_active() returns trigger language plpgsql security definer set search_path = public as $$
declare offline boolean := coalesce(current_setting('app.offline_sync', true), 'off') = 'on';
begin
  if old.status = 'draft' and new.status = 'issued' and not offline
     and (select status from organizations where id = new.org_id) <> 'active' then
    raise exception 'Account suspended. You can still view, print and export your data. Contact support to reactivate.';
  end if;
  return new;
end $$;
create trigger trg_enforce_org_active before update on documents for each row execute function app.enforce_org_active();

revoke execute on function public.am_i_platform_admin() from public;
revoke execute on function public.admin_list_orgs() from public;
revoke execute on function public.admin_set_plan(uuid, text, text, date, text) from public;
revoke execute on function public.admin_set_org_status(uuid, text, text) from public;
revoke execute on function public.admin_audit() from public;
grant execute on function public.am_i_platform_admin() to authenticated;
grant execute on function public.admin_list_orgs() to authenticated;
grant execute on function public.admin_set_plan(uuid, text, text, date, text) to authenticated;
grant execute on function public.admin_set_org_status(uuid, text, text) to authenticated;
grant execute on function public.admin_audit() to authenticated;
-- Bootstrap (run by the owner in the SQL editor; never from the app):  insert into platform_admins (user_id) values ('<your auth user id>');

-- ===== 0013_plans_v2.sql =====
-- InvoiceFlow 0013: concrete plan lineup (4 public plans + 1 custom). STATUS: written, NOT executed.
-- All numbers are the author's ESTIMATES from business-size reasoning (see PLANS.md), not measured customer data and not market-verified
-- prices. They are DATA: change them with an UPDATE, no code change needed. Pricing is a PROPOSAL to validate with real customers.
alter table plans add column if not exists is_public boolean not null default true;
alter table plans add column if not exists price_annual_minor int;           -- null = not offered / custom
alter table plans add column if not exists tagline text;

update plans set tagline = 'Try it on real invoices. Works offline.',
  limits = '{"invoices_per_month":30,"users":1,"warehouses":1,"devices":2}',
  features = '{"offline":true,"batch_tracking":true,"multi_warehouse":false,"accounting":false,"api":false,"audit_export":false}',
  price_monthly_minor = 0, price_annual_minor = 0, is_public = true where code = 'free';
update plans set tagline = 'For a shop or small team billing every day.',
  limits = '{"invoices_per_month":600,"users":3,"warehouses":2,"devices":5}',
  features = '{"offline":true,"batch_tracking":true,"multi_warehouse":true,"accounting":false,"api":false,"audit_export":false}',
  price_monthly_minor = 149900, price_annual_minor = 1499000, is_public = true where code = 'plus';
update plans set tagline = 'For a distributor with salesmen and several godowns.',
  limits = '{"invoices_per_month":4000,"users":10,"warehouses":5,"devices":15}',
  features = '{"offline":true,"batch_tracking":true,"multi_warehouse":true,"accounting":true,"api":false,"audit_export":true}',
  price_monthly_minor = 399900, price_annual_minor = 3999000, is_public = true where code = 'premium';
update plans set tagline = 'For multi-branch and franchise businesses.',
  limits = '{"invoices_per_month":20000,"users":50,"warehouses":25,"devices":100}',
  features = '{"offline":true,"batch_tracking":true,"multi_warehouse":true,"accounting":true,"api":true,"audit_export":true}',
  price_monthly_minor = 1299900, price_annual_minor = 12999000, is_public = true where code = 'franchise';
update plans set tagline = 'Custom terms for very large organisations.',
  limits = '{}', features = '{"offline":true,"batch_tracking":true,"multi_warehouse":true,"accounting":true,"api":true,"audit_export":true}',
  price_monthly_minor = null, price_annual_minor = null, is_public = false where code = 'ultra';

-- clients may only list public plans (their own current plan is returned by get_entitlements regardless)
drop policy if exists plans_read on plans;
create policy plans_read on plans for select to authenticated using (is_public or app.is_platform_admin());

-- ===== 0014_upgrade_orders.sql =====
-- InvoiceFlow 0014: manual-payment upgrade flow (no gateway needed) + subscription period enforcement. STATUS: written, NOT executed.
-- Prices are computed ON THE SERVER from `plans`; the client never sends an amount. A platform admin confirms the payment (reason + audit).
-- This is deliberately provider-neutral: a gateway webhook can later call the same "confirm" step. No card data is ever stored.

create table platform_settings (key text primary key, value text not null);
alter table platform_settings enable row level security;                 -- no policies: only the function below reads it
insert into platform_settings values ('payment_instructions', 'Payment details are not configured yet. Contact support.') on conflict do nothing;

create table plan_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  plan_code text not null references plans(code),
  period text not null check (period in ('monthly','annual')),
  amount_minor int not null check (amount_minor > 0),
  status text not null default 'awaiting_payment' check (status in ('awaiting_payment','submitted','paid','rejected','cancelled')),
  reference text, created_by uuid, created_at timestamptz not null default now(),
  decided_by uuid, decided_at timestamptz, decision_reason text
);
alter table plan_orders enable row level security;
create policy order_read on plan_orders for select using (org_id in (select app.my_orgs()));   -- no write policies

-- FIX: a paid period must actually end. 5 days of grace after current_period_end, then the account falls back to Free limits (data is never deleted).
create or replace function app.plan_of(p_org uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select plan_code from subscriptions
                   where org_id = p_org and status in ('trialing','active','past_due')
                     and (current_period_end is null or current_period_end + 5 >= current_date)), 'free') $$;

create or replace function public.get_payment_instructions() returns text language sql stable security definer set search_path = public as $$
  select value from platform_settings where key = 'payment_instructions' $$;

create or replace function public.request_upgrade(p_org uuid, p_plan text, p_period text) returns uuid
language plpgsql security definer set search_path = public as $$
declare p plans%rowtype; cur_rank int; amt int; oid uuid;
begin
  if not app.has_role(p_org, array['owner','admin']) then raise exception 'Not allowed'; end if;
  select * into p from plans where code = p_plan and is_public;
  if not found or coalesce(p.price_monthly_minor, 0) <= 0 then raise exception 'Choose a paid plan'; end if;
  select rank into cur_rank from plans where code = app.plan_of(p_org);
  if p.rank < cur_rank then raise exception 'Choose your current plan or a higher one'; end if;
  amt := case p_period when 'annual' then p.price_annual_minor when 'monthly' then p.price_monthly_minor end;
  if amt is null or amt <= 0 then raise exception 'This billing period is not available for the plan'; end if;
  update plan_orders set status = 'cancelled' where org_id = p_org and status in ('awaiting_payment','submitted');   -- one open order at a time
  insert into plan_orders (org_id, plan_code, period, amount_minor, created_by) values (p_org, p_plan, p_period, amt, (auth.user_id())::uuid) returning id into oid;
  return oid;
end $$;

create or replace function public.submit_payment_reference(p_order uuid, p_reference text) returns void
language plpgsql security definer set search_path = public as $$
declare o plan_orders%rowtype;
begin
  select * into o from plan_orders where id = p_order for update;
  if not found or not app.has_role(o.org_id, array['owner','admin']) then raise exception 'Not allowed'; end if;
  if o.status not in ('awaiting_payment','submitted') then raise exception 'This order is no longer open'; end if;
  if length(trim(coalesce(p_reference, ''))) < 4 then raise exception 'Enter the payment reference or transaction ID'; end if;
  update plan_orders set reference = trim(p_reference), status = 'submitted' where id = p_order;
end $$;

create or replace function public.admin_list_orders()
returns table (r_id uuid, r_org_id uuid, r_org_name text, r_plan text, r_period text, r_amount int, r_status text, r_reference text, r_created timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.is_platform_admin() then raise exception 'Not allowed'; end if;
  return query select q.id, q.org_id, o.name, q.plan_code, q.period, q.amount_minor, q.status, q.reference, q.created_at
    from plan_orders q join organizations o on o.id = q.org_id where q.status in ('awaiting_payment','submitted') order by q.created_at desc limit 200;
end $$;

create or replace function public.admin_confirm_order(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare o plan_orders%rowtype; s subscriptions%rowtype; start_d date; end_d date;
begin
  if not app.is_platform_admin() then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required'; end if;
  select * into o from plan_orders where id = p_order for update;
  if not found then raise exception 'Order not found'; end if;
  if o.status not in ('awaiting_payment','submitted') then raise exception 'This order is already decided'; end if;
  select * into s from subscriptions where org_id = o.org_id;
  start_d := case when found and s.plan_code = o.plan_code and s.current_period_end is not null and s.current_period_end >= current_date
                  then s.current_period_end else current_date end;                                 -- renewal extends, change starts today
  end_d := (start_d + case o.period when 'annual' then interval '1 year' else interval '1 month' end)::date;
  insert into subscriptions (org_id, plan_code, status, current_period_start, current_period_end)
    values (o.org_id, o.plan_code, 'active', start_d, end_d)
    on conflict (org_id) do update set plan_code = excluded.plan_code, status = 'active', current_period_start = excluded.current_period_start, current_period_end = excluded.current_period_end;
  update plan_orders set status = 'paid', decided_by = (auth.user_id())::uuid, decided_at = now(), decision_reason = trim(p_reason) where id = p_order;
  insert into platform_audit (admin_id, org_id, action, detail, reason)
    values ((auth.user_id())::uuid, o.org_id, 'confirm_payment', jsonb_build_object('order', p_order, 'plan', o.plan_code, 'period', o.period, 'amount_minor', o.amount_minor, 'reference', o.reference), trim(p_reason));
end $$;

create or replace function public.admin_reject_order(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare o plan_orders%rowtype;
begin
  if not app.is_platform_admin() then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required'; end if;
  select * into o from plan_orders where id = p_order for update;
  if not found or o.status not in ('awaiting_payment','submitted') then raise exception 'This order is already decided'; end if;
  update plan_orders set status = 'rejected', decided_by = (auth.user_id())::uuid, decided_at = now(), decision_reason = trim(p_reason) where id = p_order;
  insert into platform_audit (admin_id, org_id, action, detail, reason) values ((auth.user_id())::uuid, o.org_id, 'reject_payment', jsonb_build_object('order', p_order), trim(p_reason));
end $$;

revoke execute on function public.get_payment_instructions() from public;
revoke execute on function public.request_upgrade(uuid, text, text) from public;
revoke execute on function public.submit_payment_reference(uuid, text) from public;
revoke execute on function public.admin_list_orders() from public;
revoke execute on function public.admin_confirm_order(uuid, text) from public;
revoke execute on function public.admin_reject_order(uuid, text) from public;
grant execute on function public.get_payment_instructions() to authenticated;
grant execute on function public.request_upgrade(uuid, text, text) to authenticated;
grant execute on function public.submit_payment_reference(uuid, text) to authenticated;
grant execute on function public.admin_list_orders() to authenticated;
grant execute on function public.admin_confirm_order(uuid, text) to authenticated;
grant execute on function public.admin_reject_order(uuid, text) to authenticated;
-- Owner sets the payment instructions in the SQL editor:  update platform_settings set value = '...' where key = 'payment_instructions';

-- ===== 0015_customers_region_credit.sql =====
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

-- ===== 0016_fix_apply_movement.sql =====
-- 0016: FIX found by the first real Postgres run (12 Dec 2026).
-- Bug: app.apply_movement() used INSERT ... ON CONFLICT DO UPDATE. For a NEGATIVE qty_delta the proposed row
-- (qty < 0) violates CHECK (qty >= 0) BEFORE the conflict is resolved, so EVERY stock-out (any sale) failed with
-- "Insufficient stock". Fix: UPDATE the existing row first (row lock + CHECK on the new value still blocks overselling);
-- only INSERT when no row exists yet.
create or replace function app.apply_movement() returns trigger language plpgsql as $$
declare nil constant uuid := '00000000-0000-0000-0000-000000000000';
begin
  update stock_levels set qty = qty + new.qty_delta
   where warehouse_id = new.warehouse_id and product_id = new.product_id
     and coalesce(batch_id, nil) = coalesce(new.batch_id, nil);
  if found then return new; end if;
  -- first movement for this (warehouse, product, batch): a negative delta here violates CHECK (qty >= 0) => oversell blocked
  insert into stock_levels (org_id, warehouse_id, product_id, batch_id, qty)
  values (new.org_id, new.warehouse_id, new.product_id, new.batch_id, new.qty_delta)
  on conflict (warehouse_id, product_id, coalesce(batch_id, '00000000-0000-0000-0000-000000000000'))
  do update set qty = stock_levels.qty + excluded.qty;
  return new;
end $$;

-- ===== 0017_fixes_from_real_run.sql =====
-- 0017: two more bugs found by the real Postgres run (12 Dec 2026).
-- (1) app.check_compliance_tenant (0007) is shared by two tables. `tg_table_name = 'x' AND new.<field> ...` is not a safe guard:
--     Postgres resolved new.premises_licence_id even for a table that has no such column ("record new has no field").
--     Fix: branch on the table first, touch table-specific fields only inside the matching branch.
-- (2) app.guard_credit_limit (0015) ran as the calling user, who has no USAGE on schema app ("permission denied for schema app").
--     Fix: SECURITY DEFINER with a fixed search_path, like every other helper that calls app.*.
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

-- ===== 0018_remove_stock.sql =====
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

-- ===== 0019_ensure_batch.sql =====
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

-- ===== 0020_no_auth_access_for_api_role.sql =====
-- 0020: nothing that runs as the signed-in API role may touch schema "auth" directly.
-- Found on a real Neon project (16 Dec 2026): saving the first document failed with "permission denied for schema auth", because the audit
-- trigger (not SECURITY DEFINER) called (auth.user_id())::uuid as role "authenticated", which has no USAGE on schema auth there (Supabase grants it, Neon does not,
-- and only Neon's own role can change that). Fix: one SECURITY DEFINER wrapper app.uid(), the audit trigger becomes SECURITY DEFINER with a fixed
-- search_path, and the two policies that called (auth.user_id())::uuid as the signed-in role now call app.uid().
create or replace function app.uid() returns uuid language sql stable security definer set search_path = public as $$ select (auth.user_id())::uuid $$;
revoke execute on function app.uid() from public;
grant execute on function app.uid() to authenticated;

create or replace function app.audit_documents() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (org_id, user_id, entity, entity_id, action, before, after)
  values (coalesce(new.org_id, old.org_id), (auth.user_id())::uuid, 'document', coalesce(new.id, old.id), tg_op,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

drop policy if exists own_membership on memberships;
create policy own_membership on memberships using (user_id = app.uid());
drop policy if exists own_rows on onboarding_state;
create policy own_rows on onboarding_state for all using (user_id = app.uid()) with check (user_id = app.uid());

-- ===== 0021_sales_return.sql =====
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
