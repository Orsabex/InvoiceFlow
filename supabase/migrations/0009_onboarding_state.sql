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
create policy own_rows on onboarding_state for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create or replace function app.touch_onboarding() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger trg_touch_onboarding before update on onboarding_state for each row execute function app.touch_onboarding();
