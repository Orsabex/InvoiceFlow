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
  if not exists (select 1 from memberships where org_id = p_org and user_id = auth.uid()) then raise exception 'Not allowed'; end if;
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
