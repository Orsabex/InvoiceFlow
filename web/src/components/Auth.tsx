import { useState } from 'react';
import { supabase } from '../lib/supabase.ts';

export default function Auth({ onAuthed }: { onAuthed?: () => void } = {}) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [show, setShow] = useState(false); const [mode, setMode] = useState<'in' | 'up'>('in'); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true); setMsg('');
    const r = mode === 'in' ? await supabase.auth.signInWithPassword({ email, password }) : await supabase.auth.signUp({ email, password });
    setBusy(false);
    if (r.error) setMsg(r.error.message);
    else if (mode === 'up' && !r.data.session) setMsg('Check your email to confirm, then sign in.');
    else onAuthed?.();   // some backends (Neon adapter) do not fire onAuthStateChange immediately: ask App to re-read the session
  }
  return (
    <div className="auth">
      <div className="auth-brand">InvoiceFlow</div>
      <p className="tag">Invoices, stock and payments, even when the power is off.</p>
      <div className="auth-card">
        <h2>{mode === 'in' ? 'Welcome back' : 'Create your account'}</h2>
        <label>Email</label><input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
        <label>Password</label>
        <div className="pw"><input type={show ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} />
          <button type="button" onClick={() => setShow(v => !v)}>{show ? 'Hide' : 'Show'}</button></div>
        <button className="primary block" disabled={busy} onClick={go}>{mode === 'in' ? 'Sign in' : 'Create account'}</button>
        {msg && <p className="err">{msg}</p>}
        <button className="link" onClick={() => setMode(m => (m === 'in' ? 'up' : 'in'))}>{mode === 'in' ? 'New here?' : 'Have an account?'}</button>
      </div>
    </div>
  );
}
