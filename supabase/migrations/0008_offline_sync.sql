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
  insert into devices (org_id, user_id, label, code) values (p_org, auth.uid(), p_label, c);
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
          (p_doc->>'tax_total')::numeric, (p_doc->>'grand_total')::numeric, p_client_uuid, auth.uid())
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
