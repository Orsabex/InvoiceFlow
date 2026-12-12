// Decides what to show for onboarding. The SERVER state (per account) is the source of truth.
// Device-local state is only used before an account exists, and as a fallback that can never FORCE a full flow on a returning user.
export type FlowStatus = 'in_progress' | 'completed' | 'skipped';
export interface ServerState { flowVersion: number; status: FlowStatus; step: string | null; answers: Record<string, unknown>; }
export interface LocalState { step: string | null; answers: Record<string, unknown>; completed?: boolean; }
export type Decision =
  | { action: 'skip' }                                                               // returning user: nothing to show
  | { action: 'show'; step: null; answers: Record<string, unknown>; migrate: boolean }  // brand-new user
  | { action: 'resume'; step: string | null; answers: Record<string, unknown>; migrate: boolean }
  | { action: 'contextual'; fromVersion: number }                                    // completed earlier; only short tips for NEW major features
  | { action: 'defer' };                                                             // backend unreachable & unknown: do not block the app

/** server === undefined means "could not reach the backend"; null means "reachable, no row yet". */
export function decideOnboarding(server: ServerState | null | undefined, local: LocalState | null, currentVersion: number): Decision {
  if (server === undefined) return local?.completed ? { action: 'skip' } : { action: 'defer' };
  if (server) {
    if (server.status === 'in_progress') return { action: 'resume', step: server.step, answers: { ...(local?.answers ?? {}), ...server.answers }, migrate: false };
    return currentVersion > server.flowVersion ? { action: 'contextual', fromVersion: server.flowVersion } : { action: 'skip' };
  }
  if (local && (local.step || Object.keys(local.answers).length)) return { action: 'resume', step: local.step, answers: local.answers, migrate: true };
  return { action: 'show', step: null, answers: {}, migrate: false };
}
