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
  select exists (select 1 from platform_admins where user_id = auth.uid()) $$;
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
    values (auth.uid(), p_org, 'set_plan', jsonb_build_object('plan', p_plan, 'status', p_status, 'period_end', p_period_end), trim(p_reason));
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
    values (auth.uid(), p_org, case when p_status = 'suspended' then 'suspend' else 'reactivate' end, '{}'::jsonb, trim(p_reason));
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
