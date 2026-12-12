import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.ts';
import { renameOrganization, updateBranch, updateOrgSettings } from '../lib/api.ts';
import PaperPicker from './PaperPicker.tsx';
import PlanCard from './PlanCard.tsx';
import { store, loadCache, saveCache } from '../lib/offline.ts';
import { effectivePaper, getDevicePaper, setDevicePaper } from '../lib/printSettings.ts';

export default function Settings({ orgId }: { orgId: string }) {
  const [name, setName] = useState(''); const [branchId, setBranchId] = useState<string | null>(null);
  const [companyPaper, setCompanyPaper] = useState<string>(loadCache(orgId)?.defaultPaper ?? 'a4'); const [devicePaper, setDevPaper] = useState(() => effectivePaper(store, orgId, loadCache(orgId)?.defaultPaper)); const [pkey, setPkey] = useState(0);
  const [address, setAddress] = useState(''); const [taxNo, setTaxNo] = useState(''); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => {
    (async () => {
      const [o, b] = await Promise.all([
        supabase.from('organizations').select('name,settings').eq('id', orgId).single(),
        supabase.from('branches').select('id,address,tax_reg_no').eq('org_id', orgId).limit(1),
      ]);
      setName((o.data as { name: string } | null)?.name ?? '');
      const dp = (o.data as { settings?: { default_paper?: string } } | null)?.settings?.default_paper; if (dp) setCompanyPaper(dp);
      const br = (b.data as { id: string; address: string | null; tax_reg_no: string | null }[] | null)?.[0];
      if (br) { setBranchId(br.id); setAddress(br.address ?? ''); setTaxNo(br.tax_reg_no ?? ''); }
    })();
  }, [orgId]);
  async function save() {
    setMsg(null);
    try { await renameOrganization(orgId, name); if (branchId) await updateBranch(branchId, address, taxNo); setMsg({ ok: true, t: 'Saved' }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  }
  async function saveCompanyPaper() {
    setMsg(null);
    try {
      await updateOrgSettings(orgId, { default_paper: companyPaper });
      const c = loadCache(orgId); if (c) saveCache(orgId, { ...c, defaultPaper: companyPaper });
      setDevPaper(effectivePaper(store, orgId, companyPaper)); setMsg({ ok: true, t: 'Company paper saved' });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  }
  return (
    <div className="wrap"><h1>Business settings</h1>
      <div className="line">
        <label>Business name</label><input value={name} onChange={e => setName(e.target.value)} />
        <label style={{ marginTop: 8 }}>Address (printed on invoices)</label><input value={address} onChange={e => setAddress(e.target.value)} />
        <label style={{ marginTop: 8 }}>Tax registration no. (printed on invoices)</label><input value={taxNo} onChange={e => setTaxNo(e.target.value)} />
        <p className="sub">Number format is not validated yet. Invoice prefix settings are not available yet.</p>
        <button className="primary" onClick={save}>Save</button>
        {msg && <p className={msg.ok ? 'sub' : 'err'}>{msg.t}</p>}
      </div>
      <div className="line"><b>Printing</b>
        <PaperPicker label="Company default paper (owner/admin)" value={companyPaper} onChange={setCompanyPaper} />
        <button onClick={saveCompanyPaper}>Save company default</button>
        <div style={{ marginTop: 14 }}><PaperPicker key={pkey} label="This device (wins over the company default)" value={devicePaper} onChange={id => { setDevicePaper(store, orgId, id); setDevPaper(id); }} /></div>
        {getDevicePaper(store, orgId) && <button onClick={() => { setDevicePaper(store, orgId, null); setDevPaper(effectivePaper(store, orgId, companyPaper)); setPkey(k => k + 1); }}>Use company default on this device</button>}
        <p className="sub">Each phone or PC can print on a different paper. Any roll width from 30 to 210 mm works.</p>
      </div>
      <PlanCard orgId={orgId} />
    </div>
  );
}
