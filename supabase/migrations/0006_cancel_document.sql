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
              case when m.qty_delta < 0 then 'return_in' else 'return_out' end, d.id, m.doc_line_id, auth.uid());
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
         cancelled_at = now(), cancelled_by = auth.uid() where id = d.id;   -- audit trigger records before/after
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
