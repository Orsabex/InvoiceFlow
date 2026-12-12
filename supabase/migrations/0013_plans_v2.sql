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
