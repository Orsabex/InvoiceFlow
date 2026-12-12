import { useCallback, useEffect, useState } from 'react';
import { outbox, syncOutbox, refreshCache } from '../lib/offline.ts';
import { requestPersistence, buildBackup, downloadText, isIOS, isStandalone } from '../lib/storage.ts';

/** Always-visible connection + sync status. Auto-syncs on reconnect and every 30 s while anything is pending. */
export default function SyncBar({ orgId }: { orgId: string }) {
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(outbox.pendingCount());
  const [attention, setAttention] = useState(outbox.needsAttention());
  const [syncing, setSyncing] = useState(false);
  const [persist, setPersist] = useState<'persistent' | 'best-effort' | 'unsupported' | null>(null);
  useEffect(() => { void requestPersistence().then(setPersist); }, []);
  const read = () => { setPending(outbox.pendingCount()); setAttention(outbox.needsAttention()); };

  const sync = useCallback(async () => {
    if (!navigator.onLine || outbox.pendingCount() === 0) return;
    setSyncing(true); const r = await syncOutbox(); setSyncing(false); read();
    if (r.remaining === 0) void refreshCache(orgId);
  }, [orgId]);

  useEffect(() => {
    const on = () => { setOnline(true); void sync(); }; const off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('if-outbox-changed', read);
    const poll = setInterval(read, 1000); const retry = setInterval(() => void sync(), 30_000); void sync();
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('if-outbox-changed', read); clearInterval(poll); clearInterval(retry); };
  }, [sync]);

  if (online && pending === 0 && attention.length === 0) return null;
  return (
    <div style={{ padding: '6px 14px', fontSize: 13, borderBottom: '1px solid var(--line)', background: 'var(--card)' }} role="status">
      {!online && <b>Offline</b>}
      {!online && ' — you can keep billing; invoices sync when the connection returns. '}
      {pending > 0 && <span>{pending} invoice{pending > 1 ? 's' : ''} waiting to sync. </span>}
      {pending > 0 && <button style={{ minHeight: 28, marginRight: 6 }} onClick={() => { const b = buildBackup(outbox.list().filter(o => o.status === 'pending')); downloadText(b.filename, b.text); }}>Save backup</button>}
      {pending > 0 && persist !== 'persistent' && (
        <div className="sub">{isIOS() && !isStandalone() ? 'On iPhone, add this app to your Home Screen so the browser does not clear unsynced invoices. ' : 'Storage is not protected by the browser. '}Use "Save backup" if you will stay offline for long.</div>
      )}
      {online && pending > 0 && <button style={{ minHeight: 28 }} disabled={syncing} onClick={() => void sync()}>{syncing ? 'Syncing…' : 'Sync now'}</button>}
      {attention.map(o => (
        <div key={o.id} className="err">Needs review: {o.lastError} <button style={{ minHeight: 24 }} onClick={() => { outbox.dismiss(o.id); read(); }}>Dismiss</button></div>
      ))}
    </div>
  );
}
