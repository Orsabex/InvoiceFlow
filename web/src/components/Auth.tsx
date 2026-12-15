import { useState } from 'react';
import { supabase } from '../lib/supabase.ts';

export default function Auth({ onAuthed }: { onAuthed?: () => void } = {}) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'in' | 'up'>('in'); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true); setMsg('');
    const r = mode === 'in' ? await supabase.auth.signInWithPassword({ email, password }) : await supabase.auth.signUp({ email, password });
    setBusy(false);
    if (r.error) setMsg(r.error.message);
    else if (mode === 'up' && !r.data.session) setMsg('Check your email to confirm, then sign in.');
    else onAuthed?.();
  }
  return (
    <div className="wrap">
      <h1>InvoiceFlow</h1>
      <div className="line">
        <label>Email</label><input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
        <label style={{ marginTop: 8 }}>Password</label><input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} />
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button className="primary" disabled={busy} onClick={go}>{mode === 'in' ? 'Sign in' : 'Create account'}</button>
          <button onClick={() => setMode(m => (m === 'in' ? 'up' : 'in'))}>{mode === 'in' ? 'New here?' : 'Have an account?'}</button>
        </div>
        {msg && <p className="err">{msg}</p>}
      </div>
    </div>
  );
}
