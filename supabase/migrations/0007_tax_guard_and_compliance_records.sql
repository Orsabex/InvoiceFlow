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
