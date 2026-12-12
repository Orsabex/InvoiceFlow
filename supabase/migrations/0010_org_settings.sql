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
