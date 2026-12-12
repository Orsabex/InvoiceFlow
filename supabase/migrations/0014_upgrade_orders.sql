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
  insert into plan_orders (org_id, plan_code, period, amount_minor, created_by) values (p_org, p_plan, p_period, amt, auth.uid()) returning id into oid;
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
  update plan_orders set status = 'paid', decided_by = auth.uid(), decided_at = now(), decision_reason = trim(p_reason) where id = p_order;
  insert into platform_audit (admin_id, org_id, action, detail, reason)
    values (auth.uid(), o.org_id, 'confirm_payment', jsonb_build_object('order', p_order, 'plan', o.plan_code, 'period', o.period, 'amount_minor', o.amount_minor, 'reference', o.reference), trim(p_reason));
end $$;

create or replace function public.admin_reject_order(p_order uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare o plan_orders%rowtype;
begin
  if not app.is_platform_admin() then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'A reason is required'; end if;
  select * into o from plan_orders where id = p_order for update;
  if not found or o.status not in ('awaiting_payment','submitted') then raise exception 'This order is already decided'; end if;
  update plan_orders set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_reason = trim(p_reason) where id = p_order;
  insert into platform_audit (admin_id, org_id, action, detail, reason) values (auth.uid(), o.org_id, 'reject_payment', jsonb_build_object('order', p_order), trim(p_reason));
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
