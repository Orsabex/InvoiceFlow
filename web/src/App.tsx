import './lib/native.ts';
import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, configured } from './lib/supabase.ts';
import { createOrganization, amIPlatformAdmin } from './lib/api.ts';
import Auth from './components/Auth.tsx';
import InvoiceEditor from './components/InvoiceEditor.tsx';
import Products from './components/Products.tsx';
import Stock from './components/Stock.tsx';
import Purchase from './components/Purchase.tsx';
import Documents from './components/Documents.tsx';
import Payments from './components/Payments.tsx';
import Settings from './components/Settings.tsx';
import SyncBar from './components/SyncBar.tsx';
import AdminPanel from './components/AdminPanel.tsx';
import Reports from './components/Reports.tsx';
import Dashboard from './components/Dashboard.tsx';
import Customers from './components/Customers.tsx';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [orgChecked, setOrgChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [role, setRole] = useState<string | null>(null);
  const [tab, setTab] = useState<'invoice' | 'documents' | 'payments' | 'customers' | 'products' | 'stock' | 'purchase' | 'home' | 'settings' | 'admin' | 'reports'>('invoice');
  const [bizName, setBizName] = useState(''); const [err, setErr] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) { setOrgId(null); setOrgChecked(false); setIsAdmin(false); return; }
    void amIPlatformAdmin().then(setIsAdmin);
    const key = `if_last_org_${session.user.id}`;
    supabase.from('memberships').select('org_id,role').limit(1).then(({ data, error }) => {
      const row = (data as { org_id: string; role: string }[] | null)?.[0]; const live = row?.org_id ?? null;
      if (live) { localStorage.setItem(key, live); localStorage.setItem(key + '_role', row!.role); setOrgId(live); setRole(row!.role); }
      else if (error) { setOrgId(localStorage.getItem(key)); setRole(localStorage.getItem(key + '_role')); }   // offline / backend down: keep working in the last known business, never show "set up your business"
      else setOrgId(null);
      setOrgChecked(true);
    });
  }, [session]);

  // UI gating only: cashiers/salesmen/warehouse staff do not see reports. (Server-side read restrictions are a known gap, see HANDOVER.)
  const canReports = role === null || ['owner', 'admin', 'accountant', 'viewer'].includes(role);
  if (!configured) return <div className="wrap"><h1>Setup needed</h1><p>Copy <code>.env.example</code> to <code>.env</code> and add your Supabase URL and anon key (on the <code>neon</code> branch: <code>VITE_NEON_URL</code>).</p></div>;
  if (!ready) return null;
  if (!session) return <Auth onAuthed={() => { void supabase.auth.getSession().then(({ data }) => setSession(data.session)); }} />;
  if (!orgChecked) return null;
  if (!orgId && isAdmin) return (<><nav style={{ display: 'flex', padding: '8px 14px', borderBottom: '1px solid var(--line)' }}><button style={{ marginLeft: 'auto' }} onClick={() => supabase.auth.signOut()}>Sign out</button></nav><AdminPanel /></>);
  if (!orgId) return (
    <div className="auth"><div className="auth-brand">InvoiceFlow</div><p className="tag">One last step: name your business.</p>
      <div className="auth-card"><h2>Set up your business</h2><label>Business name</label><input value={bizName} onChange={e => setBizName(e.target.value)} />
        <button className="primary block" onClick={async () => {
          try { setOrgId(await createOrganization(bizName, ['general'])); } catch (e) { setErr((e as Error).message); }
        }}>Create</button>{err && <p className="err">{err}</p>}
        <button className="link" onClick={() => supabase.auth.signOut()}>Sign out</button></div></div>
  );
  return (
    <>
      <nav className="tabs" style={{ display: 'flex', gap: 6, padding: '8px 14px', overflowX: 'auto', borderBottom: '1px solid var(--line)', position: 'sticky', top: 'var(--safe-top)', background: 'var(--bg)', zIndex: 1 }}>
        {([...['invoice', 'documents', 'payments', 'customers', 'products', 'stock', 'purchase', ...(canReports ? ['home', 'reports'] : []), 'settings'], ...(isAdmin ? ['admin'] : [])] as ('invoice' | 'documents' | 'payments' | 'customers' | 'products' | 'stock' | 'purchase' | 'home' | 'settings' | 'admin' | 'reports')[]).map(t => (
          <button key={t} className={tab === t ? 'primary' : ''} onClick={e => { setTab(t); e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }} style={{ textTransform: 'capitalize', whiteSpace: 'nowrap', flexShrink: 0 }}>{t}</button>
        ))}
        <button style={{ marginLeft: 'auto', whiteSpace: 'nowrap', flexShrink: 0 }} onClick={() => supabase.auth.signOut()}>Sign out</button>
      </nav>
      <SyncBar orgId={orgId} />
      {tab === 'invoice' && <InvoiceEditor orgId={orgId} />}
      {tab === 'documents' && <Documents orgId={orgId} />}
      {tab === 'payments' && <Payments orgId={orgId} />}
      {tab === 'customers' && <Customers orgId={orgId} role={role} />}
      {tab === 'home' && canReports && <Dashboard orgId={orgId} />}
      {tab === 'reports' && canReports && <Reports orgId={orgId} />}
      {tab === 'admin' && <AdminPanel />}
      {tab === 'settings' && <Settings orgId={orgId} />}
      {tab === 'products' && <Products orgId={orgId} />}
      {tab === 'stock' && <Stock orgId={orgId} />}
      {tab === 'purchase' && <Purchase orgId={orgId} />}
    </>
  );
}
