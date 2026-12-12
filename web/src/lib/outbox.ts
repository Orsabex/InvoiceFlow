// Offline outbox: operations are queued locally and replayed in order when the network is back.
// Every op has a stable id (used as the server-side idempotency key), so retries can never double-post.
export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export type OpStatus = 'pending' | 'rejected' | 'conflict';
export interface Op { id: string; type: string; payload: unknown; status: OpStatus; attempts: number; createdAt: string; lastError?: string }
export type SendResult = { kind: 'ok' } | { kind: 'network' } | { kind: 'rejected'; reason: string } | { kind: 'conflict'; reason: string };

export class Outbox {
  private flushing = false;
  private store: KV;
  private key: string;
  constructor(store: KV, key = 'if_outbox') { this.store = store; this.key = key; }
  list(): Op[] { try { return JSON.parse(this.store.getItem(this.key) ?? '[]') as Op[]; } catch { return []; } }
  private save(ops: Op[]) { this.store.setItem(this.key, JSON.stringify(ops)); }
  enqueue(type: string, payload: unknown, id: string = crypto.randomUUID()): Op {
    const op: Op = { id, type, payload, status: 'pending', attempts: 0, createdAt: new Date().toISOString() };
    this.save([...this.list(), op]); return op;
  }
  pendingCount(): number { return this.list().filter(o => o.status === 'pending').length; }
  needsAttention(): Op[] { return this.list().filter(o => o.status !== 'pending'); }
  dismiss(id: string) { this.save(this.list().filter(o => o.id !== id)); }
  private patch(id: string, p: Partial<Op>) { this.save(this.list().map(o => (o.id === id ? { ...o, ...p } : o))); }

  /** Sends pending ops in order. Network failure stops the run (nothing is lost). Rejected/conflict ops are
   *  parked for a human and do NOT block the ones behind them. */
  async flush(send: (op: Op) => Promise<SendResult>): Promise<{ sent: number; remaining: number; stoppedOffline: boolean }> {
    if (this.flushing) return { sent: 0, remaining: this.pendingCount(), stoppedOffline: false };
    this.flushing = true; let sent = 0, stopped = false;
    try {
      for (const op of this.list().filter(o => o.status === 'pending')) {
        let r: SendResult;
        try { r = await send(op); } catch { r = { kind: 'network' }; }
        if (r.kind === 'ok') { this.dismiss(op.id); sent++; }
        else if (r.kind === 'network') { this.patch(op.id, { attempts: op.attempts + 1 }); stopped = true; break; }
        else this.patch(op.id, { status: r.kind, attempts: op.attempts + 1, lastError: r.reason });
      }
    } finally { this.flushing = false; }
    return { sent, remaining: this.pendingCount(), stoppedOffline: stopped };
  }
}
export const isNetworkError = (msg: string) => /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(msg);
