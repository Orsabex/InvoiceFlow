import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideOnboarding, type ServerState } from './onboarding.ts';
const done: ServerState = { flowVersion: 1, status: 'completed', step: null, answers: { role: 'distributor' } };

test('completed account never repeats onboarding, even on a fresh device with no local state', () => {
  assert.deepEqual(decideOnboarding(done, null, 1), { action: 'skip' });
});
test('reinstall: stale/empty local state cannot reopen a completed account', () => {
  assert.deepEqual(decideOnboarding(done, { step: 'welcome', answers: {} }, 1), { action: 'skip' });
});
test('skipped is respected like completed', () => {
  assert.deepEqual(decideOnboarding({ ...done, status: 'skipped' }, null, 1), { action: 'skip' });
});
test('app update with same flow version does not reset anything', () => {
  assert.deepEqual(decideOnboarding(done, null, 1), { action: 'skip' });
});
test('new MAJOR flow version -> short contextual guidance only, never the full flow', () => {
  assert.deepEqual(decideOnboarding(done, null, 2), { action: 'contextual', fromVersion: 1 });
});
test('interrupted onboarding resumes at the saved step; server answers win over local ones', () => {
  const d = decideOnboarding({ flowVersion: 1, status: 'in_progress', step: 'printer', answers: { role: 'distributor' } }, { step: 'x', answers: { role: 'retail', paper: '80mm' } }, 1);
  assert.deepEqual(d, { action: 'resume', step: 'printer', answers: { role: 'distributor', paper: '80mm' }, migrate: false });
});
test('anonymous progress is migrated once after registration', () => {
  assert.deepEqual(decideOnboarding(null, { step: 'role', answers: { role: 'pharmacy' } }, 1), { action: 'resume', step: 'role', answers: { role: 'pharmacy' }, migrate: true });
});
test('brand-new user sees the flow from the start', () => {
  assert.deepEqual(decideOnboarding(null, null, 1), { action: 'show', step: null, answers: {}, migrate: false });
});
test('backend unreachable: never force the full flow on someone who may already be onboarded', () => {
  assert.deepEqual(decideOnboarding(undefined, null, 1), { action: 'defer' });
  assert.deepEqual(decideOnboarding(undefined, { step: null, answers: {}, completed: true }, 1), { action: 'skip' });
});
