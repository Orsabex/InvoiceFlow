import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { KV } from './outbox.ts';
import { getDevicePaper, setDevicePaper, effectivePaper, paperFromPicker } from './printSettings.ts';
const mem = (): KV => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) }; };

test('precedence: device choice beats company default beats A4', () => {
  const kv = mem();
  assert.equal(effectivePaper(kv, 'o', undefined), 'a4');
  assert.equal(effectivePaper(kv, 'o', 'roll:80'), 'roll:80');
  setDevicePaper(kv, 'o', 'roll:58'); assert.equal(effectivePaper(kv, 'o', 'roll:80'), 'roll:58');
  setDevicePaper(kv, 'o', null); assert.equal(effectivePaper(kv, 'o', 'roll:80'), 'roll:80');
});
test('invalid values are ignored, not stored', () => {
  const kv = mem(); setDevicePaper(kv, 'o', 'roll:5'); assert.equal(getDevicePaper(kv, 'o'), null);
  kv.setItem('if_paper_o', 'garbage'); assert.equal(getDevicePaper(kv, 'o'), null); assert.equal(effectivePaper(kv, 'o', 'bad'), 'a4');
});
test('settings are per company', () => {
  const kv = mem(); setDevicePaper(kv, 'o1', 'roll:58'); assert.equal(getDevicePaper(kv, 'o2'), null);
});
test('picker: presets and custom mm are validated', () => {
  assert.deepEqual(paperFromPicker('roll:80', ''), { ok: true, id: 'roll:80' });
  assert.deepEqual(paperFromPicker('custom', '72'), { ok: true, id: 'roll:72' });
  for (const bad of ['', 'abc', '5', '29', '211', '1000', '58.5']) assert.equal(paperFromPicker('custom', bad).ok, false, bad);
  assert.equal(paperFromPicker('nonsense', '').ok, false);
});
