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
$$ select org_id from memberships where user_id = auth.uid() $$;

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
  values (coalesce(new.org_id, old.org_id), auth.uid(), 'document', coalesce(new.id, old.id), tg_op,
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
create policy own_membership on memberships using (user_id = auth.uid());
-- TODO next migration: role-based write policies, FEFO allocation function, posting functions
-- (document issue -> stock_movements + journal_entries in one transaction), offline-sync RPC.
